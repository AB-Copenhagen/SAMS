import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { getCurrentUser } from '../../../lib/auth';
import { getShortLinkById, getShortLinkClickStats, getShortLinkDailyClicks, getShortLinkUrl, isShortLinkActive } from '../../../lib/short-links';
import AppShell from '../../../components/AppShell';
import ShortLinkPanel from '../../../components/ShortLinkPanel';
import BarChart from '../../../components/charts/BarChart';

export default async function ShortLinkPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const shortLink = await getShortLinkById(params.id);
  if (!shortLink) notFound();

  const [stats, daily] = await Promise.all([
    getShortLinkClickStats(shortLink.id),
    getShortLinkDailyClicks(shortLink.id),
  ]);

  return (
    <AppShell user={user}>
      <div className="breadcrumb">
        <Link href="/short-links">Short links</Link>
        <span className="breadcrumb-sep">›</span>
        <span>{shortLink.code}</span>
      </div>

      <div style={{ maxWidth: 1100 }}>
        <div className="page-header">
          <div>
            <h1>{shortLink.code}</h1>
            <p style={{ color: '#6b7491', fontSize: 13, wordBreak: 'break-all' }}>→ {shortLink.targetUrl}</p>
          </div>
        </div>

        <ShortLinkPanel
          id={shortLink.id}
          shortUrl={getShortLinkUrl(shortLink.code)}
          active={isShortLinkActive(shortLink)}
        />

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Clicks</h3>
          <p style={{ fontSize: 13, color: '#6b7491', marginTop: 0 }}>
            {stats.total} total click{stats.total !== 1 ? 's' : ''} · last 14 days below
          </p>
          <BarChart data={daily} />
        </div>
      </div>
    </AppShell>
  );
}
