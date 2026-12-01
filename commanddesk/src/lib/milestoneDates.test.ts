import { describe, expect, it } from 'vitest';
import { addDaysIso, computeCompletionPct, formatShortDate } from './milestoneDates';

describe('milestoneDates', () => {
  it('adds 14 days in UTC without timezone drift across month and year boundaries', () => {
    expect(addDaysIso('2026-11-30')).toBe('2026-12-14');
    expect(addDaysIso('2026-11-20', 14)).toBe('2026-12-04');
    expect(addDaysIso('2026-12-25', 14)).toBe('2027-01-08');
    expect(addDaysIso('2024-02-20', 14)).toBe('2024-03-05');
  });

  it('returns input unchanged for malformed dates', () => {
    expect(addDaysIso('invalid', 14)).toBe('invalid');
    expect(addDaysIso('2026-11', 14)).toBe('2026-11');
  });

  it('computes clamped completion percentage', () => {
    expect(computeCompletionPct(0, 0)).toBe(0);
    expect(computeCompletionPct(10, 3)).toBe(30);
    expect(computeCompletionPct(3, 2)).toBe(67);
    expect(computeCompletionPct(5, 8)).toBe(100);
  });

  it('formats short UTC dates', () => {
    expect(formatShortDate('2026-11-30')).toBe('Nov 30');
    expect(formatShortDate('2026-11')).toBe('2026-11');
  });
});
