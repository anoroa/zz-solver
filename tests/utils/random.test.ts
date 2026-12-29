import { describe, expect, it } from 'vitest';
import { createSeededRandom } from '../../src/utils/random';

describe('createSeededRandom', () => {
  it('is deterministic for equal seeds and different for different seeds', () => {
    const a = Array.from({ length: 20 }, createSeededRandom(42));
    const b = Array.from({ length: 20 }, createSeededRandom(42));
    const c = Array.from({ length: 20 }, createSeededRandom(43));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('returns numbers in [0, 1) for many seeds and draws', () => {
    for (let seed = 0; seed < 50; seed++) {
      const random = createSeededRandom(seed);
      for (let i = 0; i < 200; i++) {
        const value = random();
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
      }
    }
  });

  it('has a reasonably uniform rough distribution (no stuck values)', () => {
    const random = createSeededRandom(123456);
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 10000; i++) buckets[Math.floor(random() * 10)]++;
    for (const count of buckets) {
      expect(count).toBeGreaterThan(850);
      expect(count).toBeLessThan(1150);
    }
  });

  it('accepts fractional and negative seeds', () => {
    expect(() => createSeededRandom(-1)()).not.toThrow();
    const value = createSeededRandom(1.5)();
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
  });
});
