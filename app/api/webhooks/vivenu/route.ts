import { NextResponse } from 'next/server';
import { createPrismaClient, type AppPrismaClient } from '../../../../lib/db';
import { verifyVivenuSignature, getTicket, getEventType } from '../../../../lib/vivenu';

export const maxDuration = 30;
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

type ScanPayload = {
  ticketId: string;
  eventId: string;
  type: 'checkin' | 'checkout';
  scanResult: 'approved' | 'declined';
  time?: string;
};

// Observed live during match-day burst traffic: concurrent check-ins land on this table at once,
// and Turso/libSQL takes a single database-level write lock per transaction (not per-row), so
// every concurrent POST in a burst contends for the same lock regardless of which ticket/customer
// it touches. The original 50/150/400ms budget (~600ms) was sized for a brief spike; production
// logs showed a sustained backlog-catchup burst where one ticket still hit SQLITE_BUSY on Vivenu's
// own redelivery 40s after the first failure, so this budget is widened to ~8s. Delays are
// jittered (not fixed) so concurrent requests retrying together don't resynchronize onto the same
// instant and reproduce the same contention.
const BUSY_RETRY_BASE_DELAYS_MS = [100, 250, 500, 1000, 2000, 4000];

function isSqliteBusy(err: unknown): boolean {
  return err instanceof Error && err.message.includes('SQLITE_BUSY');
}

function jittered(ms: number): number {
  return ms / 2 + Math.random() * (ms / 2);
}

async function withBusyRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (const delay of BUSY_RETRY_BASE_DELAYS_MS) {
    try {
      return await fn();
    } catch (err) {
      if (!isSqliteBusy(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, jittered(delay)));
    }
  }
  return fn();
}

// Concurrent webhook deliveries for the same customer (e.g. checking into two different events
// in the same burst) read-modify-write this same JSON array — without a check, the second
// writer's stale read clobbers the first writer's addition. Retried here as a compare-and-swap
// loop rather than wrapped in a $transaction/Promise.all: see lib/playlists.ts's
// reorderPlaylistItems — Turso/libSQL's single-writer semantics mean concurrent writes there
// surface as SQLITE_BUSY, which is a write-ordering problem the shared client's retry already
// covers, not the lost-update problem this is for.
// Returns whether this call actually added `eventId` (false if another delivery already had it,
// or the customer no longer exists), so the caller only logs a CustomerActivity row once per event.
async function addAttendedEvent(db: AppPrismaClient, customerId: string, eventId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const customer = await db.customer.findUnique({
      where: { id: customerId },
      select: { vivenuAttendedEventIdsJson: true },
    });
    if (!customer) return false;

    let attendedEventIds: string[];
    try {
      attendedEventIds = JSON.parse(customer.vivenuAttendedEventIdsJson ?? '[]') as string[];
    } catch {
      attendedEventIds = [];
    }
    if (attendedEventIds.includes(eventId)) return false;

    const nextEventIds = [...attendedEventIds, eventId];
    const { count } = await db.customer.updateMany({
      // Equality on the just-read JSON string doubles as the CAS guard: it only matches (and
      // writes) if nothing else updated this customer since the read above.
      where: { id: customerId, vivenuAttendedEventIdsJson: customer.vivenuAttendedEventIdsJson },
      data: {
        vivenuAttendedEventIdsJson: JSON.stringify(nextEventIds),
        vivenuMatchesAttendedCount: nextEventIds.length,
      },
    });
    if (count === 1) return true;
    // Another delivery updated the row between the read above and this write — retry with a fresh read.
  }
  throw new Error(`addAttendedEvent: too much contention updating customer ${customerId}`);
}

// Vivenu's scan.created payload doesn't always include `time` (see module comment below) — a
// fresh `new Date()` per request only disambiguates two events by luck of the clock tick, and
// CustomerActivity's @@unique([customerId, type, occurredAt]) doesn't include eventId, so two
// different events checked into in the same millisecond collide on that constraint (previously
// masked by silently swallowing the resulting write error). Nudging by a small, deterministic
// per-event offset keeps occurredAt "now-ish" while making that collision effectively impossible.
function activityOccurredAt(scan: ScanPayload): Date {
  if (scan.time) return new Date(scan.time);
  const offsetMs = Array.from(scan.eventId).reduce((hash, ch) => (hash * 31 + ch.charCodeAt(0)) % 1000, 0);
  return new Date(Date.now() - offsetMs);
}

// Receives vivenu's scan.created webhook — the only realistic way to track match attendance,
// since the Scans API has no customerId filter (see lib/vivenu.ts's module comment). Each
// approved check-in at a SINGLE-type event adds that event to the customer's
// vivenuAttendedEventIdsJson (deduped by event, so entry/exit/re-entry scans at the same match
// only count once) and logs a CustomerActivity row.
//
// A ticket with no customerId (guest/unlinked purchase) or no matching local Customer — common
// for away-team, comp, and internal tickets — still gets recorded as a GuestCheckin row rather
// than silently dropped (see gh-62): the scan was a real, approved check-in, just not one that
// can be attributed to a CRM customer.
//
// NOTE: vivenu's docs show the envelope ({id, type, mode, data}) and confirm transaction.complete
// nests its payload under data.transaction, but never showed scan.created's actual data shape.
// This assumes the same data.scan convention and falls back to a flat payload — verify against a
// real delivery once this webhook is registered (see scripts/vivenu-register-webhook.mjs) and
// adjust the `scan` extraction below if vivenu sends something different.
export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!verifyVivenuSignature(request, rawBody)) {
    return NextResponse.json({ message: 'Invalid signature' }, { status: 401 });
  }

  const envelope = JSON.parse(rawBody) as { type: string; data: Record<string, unknown> };
  // Logged unconditionally (not just on a parse failure) since the data.scan shape below is an
  // assumption, not confirmed against a real delivery — this is the only way to check it once
  // vivenu actually sends one. Safe to remove once that's verified.
  console.log('[webhooks/vivenu] received', envelope.type, JSON.stringify(envelope.data));
  if (envelope.type !== 'scan.created') {
    return NextResponse.json({ status: 'ignored', type: envelope.type });
  }

  const scan = (envelope.data.scan ?? envelope.data) as ScanPayload;
  if (scan.type !== 'checkin' || scan.scanResult !== 'approved') {
    return NextResponse.json({ status: 'ignored', reason: 'not an approved check-in' });
  }

  const db = createPrismaClient();
  try {
    const ticket = await getTicket(scan.ticketId);

    // Only an individual match counts as "attended" — a scan against the season-pass GROUP
    // event itself isn't expected to happen, but ignore rather than miscount if it ever does.
    // Checked before customer resolution, so a non-SINGLE scan is a true no-op, not a guest
    // check-in.
    const eventType = await getEventType(scan.eventId);
    if (eventType !== 'SINGLE') {
      return NextResponse.json({ status: 'ignored', reason: `event type ${eventType}, not SINGLE` });
    }

    const customer = ticket.customerId
      ? await db.customer.findFirst({
          where: { vivenuCustomerId: ticket.customerId },
          select: { id: true },
        })
      : null;

    if (!customer) {
      // upsert, not create: a re-entry scan of the same ticket hits the @unique(ticketId)
      // constraint — keep the first-seen scannedAt rather than erroring or double-counting.
      await withBusyRetry(() =>
        db.guestCheckin.upsert({
          where: { ticketId: scan.ticketId },
          create: { eventId: scan.eventId, ticketId: scan.ticketId, scannedAt: scan.time ? new Date(scan.time) : new Date() },
          update: {},
        })
      );
      return NextResponse.json({ status: 'ok', reason: ticket.customerId ? 'no local customer for this vivenuCustomerId' : 'ticket has no linked customer', guestCheckin: true });
    }

    if (await addAttendedEvent(db, customer.id, scan.eventId)) {
      const event = await db.vivenuEvent.findUnique({ where: { id: scan.eventId } });
      await db.customerActivity.create({
        data: {
          customerId: customer.id,
          type: 'match_attended',
          occurredAt: activityOccurredAt(scan),
          detail: event?.name ? `Checked in at ${event.name}` : 'Checked in',
        },
      });
    }

    return NextResponse.json({ status: 'ok' });
  } catch (err) {
    // Logged with the scan's identifying fields rather than left as a bare uncaught throw — with
    // no error tracking wired into this app (Vercel logs only), this is the only record of which
    // scan failed. 502 (not 500) signals an upstream/Vivenu-side failure specifically, since
    // Vivenu is expected to retry the delivery on a non-2xx response.
    console.error('[webhooks/vivenu] failed', scan.ticketId, scan.eventId, err);
    return NextResponse.json({ status: 'error', reason: err instanceof Error ? err.message : String(err) }, { status: 502 });
  } finally {
    await db.$disconnect();
  }
}
