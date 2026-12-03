import { describe, it, expect, vi } from 'vitest';
import type { AppPrismaClient } from './db';
import { upsertPlayerTag, upsertSponsorTag } from './asset-tags';

// Minimal fake — only the two methods upsertPlayerTag/upsertSponsorTag actually call.
function fakeDb(existing: { status: string } | null) {
  return {
    assetPlayerTag: {
      findUnique: vi.fn().mockResolvedValue(existing),
      upsert: vi.fn().mockResolvedValue({ id: 'new-row', status: 'confirmed' }),
    },
    assetSponsorTag: {
      findUnique: vi.fn().mockResolvedValue(existing),
      upsert: vi.fn().mockResolvedValue({ id: 'new-row', status: 'confirmed' }),
    },
  } as unknown as AppPrismaClient;
}

describe('upsertPlayerTag', () => {
  it('reports changed: true when no row exists yet', async () => {
    const db = fakeDb(null);
    const result = await upsertPlayerTag('asset1', 'player1', 'manual', null, 'confirmed', db);
    expect(result.changed).toBe(true);
    expect(db.assetPlayerTag.upsert).toHaveBeenCalled();
  });

  it('reports changed: true when the existing row is still suggested', async () => {
    const db = fakeDb({ status: 'suggested' });
    const result = await upsertPlayerTag('asset1', 'player1', 'manual', null, 'confirmed', db);
    expect(result.changed).toBe(true);
    expect(db.assetPlayerTag.upsert).toHaveBeenCalled();
  });

  it('reports changed: false and does not touch the row when it was already rejected', async () => {
    const rejected = { status: 'rejected' };
    const db = fakeDb(rejected);
    const result = await upsertPlayerTag('asset1', 'player1', 'manual', null, 'confirmed', db);
    expect(result.changed).toBe(false);
    expect(result.tag).toBe(rejected);
    expect(db.assetPlayerTag.upsert).not.toHaveBeenCalled();
  });
});

describe('upsertSponsorTag', () => {
  it('reports changed: false when the existing row was already rejected', async () => {
    const rejected = { status: 'rejected' };
    const db = fakeDb(rejected);
    const result = await upsertSponsorTag('asset1', 'sponsor1', 'manual', null, 'confirmed', db);
    expect(result.changed).toBe(false);
    expect(db.assetSponsorTag.upsert).not.toHaveBeenCalled();
  });
});
