import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getCurrentUser, hasPermission } from '../../../../../lib/auth';
import { getShortLinkById, getShortLinkUrl } from '../../../../../lib/short-links';

export async function GET(_: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!hasPermission(user, 'media', 'view')) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const shortLink = await getShortLinkById(params.id);
  if (!shortLink) return NextResponse.json({ message: 'Not found' }, { status: 404 });

  const buffer = await QRCode.toBuffer(getShortLinkUrl(shortLink.code), { type: 'png', width: 512 });

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'image/png',
      'Content-Disposition': `attachment; filename="${shortLink.code}.png"`,
    },
  });
}
