import { describe, it, expect, vi, beforeEach } from 'vitest';

// Keep `collectionEmbeddable` real (pure, password-hash check) and only stub the
// prisma-backed lookups, so the collection-only test exercises the actual gating logic rather
// than a mocked stand-in for it.
vi.mock('../../../lib/collections', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/collections')>();
  return {
    ...actual,
    getPublicCollectionByToken: vi.fn(),
    resolveShareTarget: vi.fn(),
    getOrCreateEmbedToken: vi.fn(),
  };
});

import { GET } from './route';
import { getPublicCollectionByToken, resolveShareTarget, getOrCreateEmbedToken } from '../../../lib/collections';

function oembedRequest(shareUrl: string): Request {
  return new Request(`https://dam.test/api/oembed?url=${encodeURIComponent(shareUrl)}`);
}

// gh-157: lock in that neither oEmbed resolution path mints an embed token for a
// password-protected collection whose share hasn't been unlocked yet — both paths already gated
// on this correctly, this just adds the regression coverage that was missing.
describe('oEmbed resolution: password-protected collection gating (gh-157)', () => {
  beforeEach(() => {
    vi.mocked(getPublicCollectionByToken).mockReset();
    vi.mocked(resolveShareTarget).mockReset();
    vi.mocked(getOrCreateEmbedToken).mockReset();
  });

  it('refuses a collection-only embed (/s/:token) for a password-protected, not-yet-unlocked collection', async () => {
    vi.mocked(getPublicCollectionByToken).mockResolvedValue({
      id: 'col1',
      name: 'Secret Collection',
      isPublic: true,
      sharePasswordHash: 'hashed-password',
    } as any);

    const response = await GET(oembedRequest('https://dam.test/s/tok123'));

    expect(response.status).toBe(404);
    expect(getOrCreateEmbedToken).not.toHaveBeenCalled();
  });

  it('refuses an asset-within-collection embed (/s/:token/:assetId) when the collection is password-protected and not unlocked', async () => {
    vi.mocked(resolveShareTarget).mockResolvedValue({ kind: 'password-required', name: 'Secret Collection' });

    const response = await GET(oembedRequest('https://dam.test/s/tok123/asset1'));

    expect(response.status).toBe(404);
    expect(getOrCreateEmbedToken).not.toHaveBeenCalled();
  });
});
