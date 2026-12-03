import { describe, it, expect } from 'vitest';
import { generateShortCode, isShortLinkActive } from './short-links';

describe('generateShortCode', () => {
  it('produces an 8-char base62 code', () => {
    const code = generateShortCode();
    expect(code).toMatch(/^[a-zA-Z0-9]{8}$/);
  });

  it('is not deterministic across calls', () => {
    expect(generateShortCode()).not.toBe(generateShortCode());
  });
});

describe('isShortLinkActive', () => {
  it('is active with no revokedAt or expiresAt', () => {
    expect(isShortLinkActive({ revokedAt: null, expiresAt: null })).toBe(true);
  });

  it('is inactive once revoked', () => {
    expect(isShortLinkActive({ revokedAt: new Date(), expiresAt: null })).toBe(false);
  });

  it('is inactive once past its expiry', () => {
    const past = new Date(Date.now() - 1000);
    expect(isShortLinkActive({ revokedAt: null, expiresAt: past })).toBe(false);
  });

  it('is active before its expiry', () => {
    const future = new Date(Date.now() + 1000 * 60 * 60);
    expect(isShortLinkActive({ revokedAt: null, expiresAt: future })).toBe(true);
  });
});
