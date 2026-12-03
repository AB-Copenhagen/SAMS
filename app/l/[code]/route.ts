import { NextResponse } from 'next/server';
import { requestIp } from '../../../lib/rate-limit';
import { getActiveShortLinkByCode, recordShortLinkClick } from '../../../lib/short-links';

export async function GET(request: Request, props: { params: Promise<{ code: string }> }) {
  const { code } = await props.params;

  const link = await getActiveShortLinkByCode(code);
  if (!link) return NextResponse.json({ message: 'Not found' }, { status: 404 });

  await recordShortLinkClick({
    shortLinkId: link.id,
    ip: requestIp(request),
    userAgent: request.headers.get('user-agent'),
  });

  return NextResponse.redirect(link.targetUrl);
}
