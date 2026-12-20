import { describe, expect, it } from 'vitest';
import { bestTime, emptyRecords, roundTime, withTime } from '../src/app/records';

describe('clear times', () => {
  const key = 'Verdant Hollow #3';
  const after = (seconds: number) => withTime(emptyRecords(), key, seconds);

  it('keeps the first clear, to a tenth of a second', () => {
    expect(bestTime(after(42.26), key)).toBe(42.3);
  });

  it('is a new best only if it beats the best as shown', () => {
    const records = after(42.26); // shown and stored as 42.3
    expect(withTime(records, key, 42.28)).toBe(records); // also 42.3: a tie, not a new best
    expect(withTime(records, key, 42.31)).toBe(records);
    const better = withTime(records, key, 42.24); // 42.2
    expect(better).not.toBe(records);
    expect(bestTime(better, key)).toBe(42.2);
  });

  it('counts a clear that rounds below the best even if it is only just under', () => {
    const records = after(42.0);
    expect(bestTime(withTime(records, key, 41.96), key)).toBe(42.0); // rounds to 42.0: a tie
    expect(withTime(records, key, 41.96)).toBe(records);
    expect(bestTime(withTime(records, key, 41.94), key)).toBe(41.9);
  });

  it('rounds half up to the tenth', () => {
    expect(roundTime(12.25)).toBe(12.3);
    expect(roundTime(12.24)).toBe(12.2);
  });
});
