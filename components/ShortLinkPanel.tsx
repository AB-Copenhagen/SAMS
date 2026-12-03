'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

interface Props {
  id: string;
  shortUrl: string;
  active: boolean;
}

// Mirrors EmbedPanel's generate/copy/revoke card shape, minus generation (a short link already
// exists by the time this renders — creation happens on the list page via NewShortLinkForm).
export default function ShortLinkPanel({ id, shortUrl, active }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  async function copyLink() {
    await navigator.clipboard.writeText(shortUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function revoke() {
    if (!confirm('Revoke this short link? Anyone who clicks it afterward will get a 404.')) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/short-links/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3 style={{ marginTop: 0 }}>Short link</h3>
      <p style={{ fontSize: 13, color: '#6b7491', marginTop: 0 }}>
        {active ? 'Live — permanent until revoked.' : 'Revoked — this link no longer redirects.'}
      </p>
      <input readOnly value={shortUrl} style={{ width: '100%', fontFamily: 'monospace', fontSize: 13 }} />
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button className="btn-secondary" type="button" onClick={copyLink}>
          {copied ? 'Copied!' : 'Copy link'}
        </button>
        <a className="btn-secondary" href={`/api/short-links/${id}/qr`} download>
          Download QR code
        </a>
        {active && (
          <button className="btn-secondary" type="button" disabled={busy} onClick={revoke} style={{ color: '#c0392b' }}>
            Revoke
          </button>
        )}
      </div>
      {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
    </div>
  );
}
