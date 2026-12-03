import { NextResponse } from 'next/server';
import { getCurrentUser, hasPermission } from '../../../lib/auth';
import { createShortLink, listShortLinks } from '../../../lib/short-links';

// Self-serve per spec (.dmx/jobs/gh-138/spec.md) — same gate as Playlists/Embeds: any staff
// member with media-edit access can create/manage a short link. Both internal and external
// target URLs are allowed (Q&A #2).

function isValidTargetUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export async function GET() {
  const user = await getCurrentUser();
  if (!hasPermission(user, 'media', 'view')) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const shortLinks = await listShortLinks();
  return NextResponse.json({ shortLinks });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, 'media', 'edit')) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const targetUrl = (body as { targetUrl?: unknown }).targetUrl;
  if (!isValidTargetUrl(targetUrl)) return NextResponse.json({ message: 'A valid http(s) targetUrl is required' }, { status: 400 });

  const expiresAtRaw = (body as { expiresAt?: unknown }).expiresAt;
  const expiresAt = typeof expiresAtRaw === 'string' && expiresAtRaw ? new Date(expiresAtRaw) : null;
  if (expiresAt && Number.isNaN(expiresAt.getTime())) {
    return NextResponse.json({ message: 'expiresAt must be a valid date' }, { status: 400 });
  }

  const shortLink = await createShortLink({ targetUrl, createdBy: user.email, expiresAt });
  return NextResponse.json(shortLink);
}
