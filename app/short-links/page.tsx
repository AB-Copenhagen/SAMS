import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getCurrentUser } from '../../lib/auth';
import { listShortLinks, getShortLinkUrl } from '../../lib/short-links';
import AppShell from '../../components/AppShell';
import NewShortLinkForm from '../../components/NewShortLinkForm';

function statusLabel(link: { revokedAt: Date | null; expiresAt: Date | null }): string {
  if (link.revokedAt) return 'Revoked';
  if (link.expiresAt && link.expiresAt < new Date()) return 'Expired';
  return 'Active';
}

export default async function ShortLinksPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const shortLinks = await listShortLinks();

  return (
    <AppShell user={user}>
      <div className="page-header">
        <div>
          <h1>Short links</h1>
          <p>{shortLinks.length} link{shortLinks.length !== 1 ? 's' : ''} · trackable short links and QR codes for press and marketing use</p>
        </div>
        <NewShortLinkForm />
      </div>

      {shortLinks.length === 0 ? (
        <div className="empty-state card">
          <h3>No short links yet</h3>
          <p>Create one to get a trackable `/l/` link and a downloadable QR code for any URL.</p>
        </div>
      ) : (
        <div className="asset-table-wrap">
          <table className="asset-table">
            <thead>
              <tr>
                <th>Short link</th>
                <th>Target</th>
                <th>Status</th>
                <th>Clicks</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {shortLinks.map((link) => (
                <tr key={link.id}>
                  <td>
                    <Link href={`/short-links/${link.id}`} style={{ fontWeight: 600, color: '#12141f', textDecoration: 'none' }} className="row-link">
                      {getShortLinkUrl(link.code).replace(/^https?:\/\//, '')}
                    </Link>
                  </td>
                  <td style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {link.targetUrl}
                  </td>
                  <td>{statusLabel(link)}</td>
                  <td>{link._count.clicks}</td>
                  <td>{link.createdAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppShell>
  );
}
