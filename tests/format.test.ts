import { describe, expect, it } from 'vitest';
import { formatUsd } from '@/lib/budget/format';

describe('formatUsd', () => {
  it('keeps small amounts readable instead of rounding them to zero', () => {
    expect(formatUsd(0)).toBe('0.00');
    expect(formatUsd(0.000042)).toBe('0.000042');
    expect(formatUsd(0.00001)).toBe('0.00001');
    expect(formatUsd(0.0123)).toBe('0.0123');
    expect(formatUsd(0.5)).toBe('0.50');
    expect(formatUsd(2)).toBe('2.00');
    expect(formatUsd(12.345)).toBe('12.35');
  });
});
