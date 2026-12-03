import { describe, it, expect } from 'vitest';
import { throttle } from './api-throttle';

describe('throttle', () => {
  it('serializes two calls sharing a key issued concurrently, instead of letting both race through off the same stale read (gh-158)', async () => {
    const key = `test-${Math.random()}`;
    const minIntervalMs = 50;

    await throttle(key, minIntervalMs); // primes lastCallAt for this key

    const start = Date.now();
    await Promise.all([throttle(key, minIntervalMs), throttle(key, minIntervalMs)]);
    const elapsed = Date.now() - start;

    // Reserved serially, these two concurrent calls must together wait ~2x minIntervalMs (one
    // slot each). Under the pre-fix TOCTOU race both would read the same stale `last` and wait
    // only ~1x minIntervalMs in total.
    expect(elapsed).toBeGreaterThanOrEqual(minIntervalMs * 2 - 15);
  });
});
