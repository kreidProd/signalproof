import { describe, expect, it } from 'vitest';
import { formatCount, formatPct, formatUsd } from './RebootPrimitives';

describe('RebootPrimitives formatting (missing != zero)', () => {
  it('renders em-dash for null/undefined/NaN instead of zero', () => {
    expect(formatUsd(null)).toBe('—');
    expect(formatUsd(undefined)).toBe('—');
    expect(formatUsd(Number.NaN)).toBe('—');
    expect(formatPct(null)).toBe('—');
    expect(formatCount(undefined)).toBe('—');
  });

  it('formats valid numbers cleanly', () => {
    expect(formatUsd(4820)).toBe('$4,820');
    expect(formatUsd(0)).toBe('$0');
    expect(formatPct(92.4)).toBe('92%');
    expect(formatCount(1420)).toBe('1,420');
  });
});
