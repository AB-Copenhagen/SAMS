import { NextResponse } from 'next/server';
import { getCurrentUser, hasPermission } from '../../../../lib/auth';
import { getShortLinkById, getShortLinkClickStats, revokeShortLink } from '../../../../lib/short-links';

export async function GET(_: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!hasPermission(user, 'media', 'view')) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const shortLink = await getShortLinkById(params.id);
  if (!shortLink) return NextResponse.json({ message: 'Not found' }, { status: 404 });

  const stats = await getShortLinkClickStats(params.id);
  return NextResponse.json({ shortLink, stats });
}

export async function DELETE(_: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, 'media', 'edit')) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const shortLink = await getShortLinkById(params.id);
  if (!shortLink) return NextResponse.json({ message: 'Not found' }, { status: 404 });

  await revokeShortLink(params.id);
  return NextResponse.json({ ok: true });
}
