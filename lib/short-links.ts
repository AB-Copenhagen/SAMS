import { randomBytes, createHmac } from 'crypto';
import { Prisma, type ShortLink } from '@prisma/client';
import { prisma } from './db';

const SHORT_CODE_BYTES = 8; // base62() below slices to this many chars, same contract as generateShareToken in lib/collections.ts

function base62(bytes: Buffer): string {
  return bytes.toString('base64url').replace(/[^a-zA-Z0-9]/g, '').slice(0, bytes.length);
}

export function generateShortCode(): string {
  return base62(randomBytes(SHORT_CODE_BYTES));
}

// Pepper reuses SESSION_SECRET rather than a dedicated env var, matching lib/share-analytics.ts's hashIp.
function hashIp(ip: string): string | undefined {
  const secret = process.env.SESSION_SECRET;
  if (!secret || ip === 'unknown') return undefined;
  return createHmac('sha256', secret).update(ip).digest('hex');
}

// Same PUBLIC_SHARE_BASE_URL / APP_BASE_URL fallback as lib/embed-security.ts and app/api/oembed/route.ts.
export function getShortLinkUrl(code: string): string {
  const base = (process.env.PUBLIC_SHARE_BASE_URL ?? process.env.APP_BASE_URL ?? '').replace(/\/$/, '');
  return `${base}/l/${code}`;
}

export function isShortLinkActive(link: Pick<ShortLink, 'revokedAt' | 'expiresAt'>): boolean {
  if (link.revokedAt) return false;
  if (link.expiresAt && link.expiresAt < new Date()) return false;
  return true;
}

type CreateShortLinkInput = {
  targetUrl: string;
  createdBy: string;
  expiresAt?: Date | null;
};

// Random 8-char codes collide rarely enough that a short retry loop is simpler than a
// reservation scheme — same tradeoff as generateShareToken in lib/collections.ts, which doesn't
// retry at all because its 24-char tokens are long enough that collision isn't a practical concern.
export async function createShortLink(input: CreateShortLinkInput): Promise<ShortLink> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.shortLink.create({
        data: {
          code: generateShortCode(),
          targetUrl: input.targetUrl,
          createdBy: input.createdBy,
          expiresAt: input.expiresAt ?? null,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
      throw err;
    }
  }
  throw new Error('Failed to generate a unique short code after 5 attempts');
}

export async function listShortLinks() {
  return prisma.shortLink.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { clicks: true } } },
  });
}

export async function getShortLinkById(id: string): Promise<ShortLink | null> {
  return prisma.shortLink.findUnique({ where: { id } });
}

export async function getActiveShortLinkByCode(code: string): Promise<ShortLink | null> {
  const link = await prisma.shortLink.findUnique({ where: { code } });
  if (!link || !isShortLinkActive(link)) return null;
  return link;
}

export async function revokeShortLink(id: string): Promise<ShortLink> {
  return prisma.shortLink.update({ where: { id }, data: { revokedAt: new Date() } });
}

type RecordClickInput = {
  shortLinkId: string;
  ip: string;
  userAgent?: string | null;
};

// Best-effort — a logging failure should never break the redirect, mirrors logShareEvent in
// lib/share-analytics.ts.
export async function recordShortLinkClick(input: RecordClickInput): Promise<void> {
  try {
    await prisma.shortLinkClick.create({
      data: {
        shortLinkId: input.shortLinkId,
        ipHash: hashIp(input.ip),
        userAgent: input.userAgent?.slice(0, 300) ?? null,
      },
    });
  } catch (err) {
    console.error('[short-links] failed to record click', err);
  }
}

export async function getShortLinkClickStats(shortLinkId: string): Promise<{ total: number; createdAts: Date[] }> {
  const [total, clicks] = await Promise.all([
    prisma.shortLinkClick.count({ where: { shortLinkId } }),
    prisma.shortLinkClick.findMany({
      where: { shortLinkId },
      select: { createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  return { total, createdAts: clicks.map((c) => c.createdAt) };
}

const DAILY_REPORT_DAYS = 14;

// Zero-filled daily click counts for the trailing DAILY_REPORT_DAYS days, ready for BarChart —
// a separate date-ranged query rather than slicing getShortLinkClickStats's full history, since
// the chart only ever needs a recent window.
export async function getShortLinkDailyClicks(shortLinkId: string, days = DAILY_REPORT_DAYS): Promise<{ label: string; value: number }[]> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  const clicks = await prisma.shortLinkClick.findMany({
    where: { shortLinkId, createdAt: { gte: since } },
    select: { createdAt: true },
  });

  const counts = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const d = new Date(since);
    d.setUTCDate(since.getUTCDate() + i);
    counts.set(d.toISOString().slice(0, 10), 0);
  }
  for (const click of clicks) {
    const key = click.createdAt.toISOString().slice(0, 10);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return [...counts.entries()].map(([date, value]) => ({
    label: new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
    value,
  }));
}
