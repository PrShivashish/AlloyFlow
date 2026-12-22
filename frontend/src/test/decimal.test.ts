import { describe, expect, it } from 'vitest';
import {
  computeInspectionPreview,
  computeReceiptPreview,
  formatKgCanonical,
  formatKgDisplay,
  isWithinTolerance,
  parseKg,
  parsePct,
} from '../lib/decimal';

describe('decimal fixed-point arithmetic', () => {
  it('computes AF-1042 WB-501 net and variance exactly', () => {
    const preview = computeReceiptPreview({
      declaredRaw: '6000',
      grossRaw: '23940',
      tareRaw: '18000',
      tolerancePct: '0.50',
      receivableKg: '10000.000',
    });

    expect(preview).not.toBeNull();
    expect(preview!.netMkg).toBe(5_940_000n);
    expect(preview!.varianceMkg).toBe(-60_000n);
    expect(preview!.withinTolerance).toBe(false);
    expect(preview!.likelyWeightCase).toBe(true);
    expect(preview!.allowedToleranceDisplay).toBe('30.000 kg');
    expect(preview!.exceedsCapacity).toBe(false);
    expect(preview!.remainingAfterMkg).toBe(4_060_000n);
  });

  it('treats exact 30.000 kg tolerance boundary as IN tolerance and 30.001 kg as OUT', () => {
    const declared = 6_000_000n;
    const tol = 50n; // 0.50%

    expect(isWithinTolerance(-30_000n, declared, tol)).toBe(true);
    expect(isWithinTolerance(30_000n, declared, tol)).toBe(true);
    expect(isWithinTolerance(-30_001n, declared, tol)).toBe(false);
    expect(isWithinTolerance(30_001n, declared, tol)).toBe(false);
  });

  it('flags any nonzero variance when tolerance is 0.00%', () => {
    const declared = 6_000_000n;
    const zeroTol = 0n;

    expect(isWithinTolerance(0n, declared, zeroTol)).toBe(true);
    expect(isWithinTolerance(1n, declared, zeroTol)).toBe(false);
    expect(isWithinTolerance(-1n, declared, zeroTol)).toBe(false);
  });

  it('rejects excessive decimal precision and invalid inputs', () => {
    expect(parseKg('12.345')).toBe(12_345n);
    expect(parseKg('12.3456')).toBeNull();
    expect(parseKg('1e3')).toBeNull();
    expect(parseKg('abc')).toBeNull();
    expect(parseKg('-5')).toBeNull();
    expect(parseKg('-5', { allowNegative: true })).toBe(-5_000n);

    expect(parsePct('0.50')).toBe(50n);
    expect(parsePct('0.501')).toBeNull();
    expect(parsePct('-0.50')).toBeNull();
  });

  it('returns null preview when tare >= gross', () => {
    expect(
      computeReceiptPreview({
        declaredRaw: '6000',
        grossRaw: '18000',
        tareRaw: '18000',
        tolerancePct: '0.50',
        receivableKg: '10000.000',
      })
    ).toBeNull();

    expect(
      computeReceiptPreview({
        declaredRaw: '6000',
        grossRaw: '17000',
        tareRaw: '18000',
        tolerancePct: '0.50',
        receivableKg: '10000.000',
      })
    ).toBeNull();
  });

  it('detects capacity excess accurately', () => {
    const preview = computeReceiptPreview({
      declaredRaw: '4160',
      grossRaw: '22160',
      tareRaw: '18000',
      tolerancePct: '0.50',
      receivableKg: '4060.000',
    });

    expect(preview).not.toBeNull();
    expect(preview!.exceedsCapacity).toBe(true);
    expect(preview!.excessMkg).toBe(100_000n);
  });

  it('computes inspection split and derived result', () => {
    const mixed = computeInspectionPreview('5940.000', '5840.000');
    expect(mixed?.rejectedMkg).toBe(100_000n);
    expect(mixed?.result).toBe('MIXED');

    const full = computeInspectionPreview('4160.000', '4160');
    expect(full?.rejectedMkg).toBe(0n);
    expect(full?.result).toBe('ACCEPTED');

    const rejected = computeInspectionPreview('100.000', '0');
    expect(rejected?.rejectedMkg).toBe(100_000n);
    expect(rejected?.result).toBe('REJECTED');

    const over = computeInspectionPreview('100.000', '100.001');
    expect(over?.exceedsNet).toBe(true);
  });

  it('formats canonical and display strings cleanly', () => {
    expect(formatKgCanonical(5_940_000n)).toBe('5940.000');
    expect(formatKgDisplay('5840.000', { unit: true })).toBe('5,840.000 kg');
    expect(formatKgDisplay('-60.000', { unit: true, signed: true })).toBe('-60.000 kg');
    expect(formatKgDisplay('30.000', { unit: true, signed: true })).toBe('+30.000 kg');
  });
});
