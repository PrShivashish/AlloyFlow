/**
 * Exact fixed-point decimal arithmetic using BigInt.
 * - Weights (kg) use millikilograms: scale = 3 (1.000 kg = 1000n)
 * - Percentages (%) use basis points: scale = 2 (1.00% = 100n)
 * Never uses floating-point math for quantities, variances, or tolerances.
 */

const DECIMAL_RE = /^(-)?(\d+)(?:\.(\d+))?$/;
const UNSIGNED_DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

export function parseScaled(
  raw: string,
  scale: number,
  options: { allowNegative?: boolean } = {}
): bigint | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const re = options.allowNegative ? DECIMAL_RE : UNSIGNED_DECIMAL_RE;
  const match = re.exec(trimmed);
  if (!match) return null;

  const isNeg = options.allowNegative ? match[1] === '-' : false;
  const intPart = options.allowNegative ? match[2] : match[1];
  const fracPart = (options.allowNegative ? match[3] : match[2]) ?? '';

  if (fracPart.length > scale) return null;

  const paddedFrac = fracPart.padEnd(scale, '0');
  const combined = BigInt(intPart + paddedFrac);
  return isNeg ? -combined : combined;
}

export function parseKg(raw: string, options?: { allowNegative?: boolean }): bigint | null {
  return parseScaled(raw, 3, options);
}

export function parsePct(raw: string): bigint | null {
  return parseScaled(raw, 2, { allowNegative: false });
}

export function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value;
}

export function formatScaledCanonical(value: bigint, scale: number): string {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const factor = 10n ** BigInt(scale);
  const whole = abs / factor;
  const frac = (abs % factor).toString().padStart(scale, '0');
  return `${neg ? '-' : ''}${whole.toString()}.${frac}`;
}

export function formatKgCanonical(mkg: bigint): string {
  return formatScaledCanonical(mkg, 3);
}

export function formatPctCanonical(bps: bigint): string {
  return formatScaledCanonical(bps, 2);
}

function addGrouping(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats an integer millikilogram or API decimal string with thousands separators.
 * Trims trailing `.000` only when `compact` is true.
 */
export function formatKgDisplay(
  value: string | bigint | null | undefined,
  options: { unit?: boolean; signed?: boolean; compact?: boolean } = {}
): string {
  if (value === null || value === undefined) return '—';
  const mkg = typeof value === 'bigint' ? value : parseKg(value, { allowNegative: true });
  if (mkg === null) return typeof value === 'string' ? value : '—';

  const neg = mkg < 0n;
  const abs = neg ? -mkg : mkg;
  const whole = addGrouping((abs / 1000n).toString());
  const frac = (abs % 1000n).toString().padStart(3, '0');

  let num: string;
  if (options.compact && frac === '000') {
    num = whole;
  } else {
    num = `${whole}.${frac}`;
  }

  let sign = '';
  if (neg) {
    sign = '-';
  } else if (options.signed && mkg > 0n) {
    sign = '+';
  }

  return `${sign}${num}${options.unit ? ' kg' : ''}`;
}

export function formatPctDisplay(value: string | bigint): string {
  const bps = typeof value === 'bigint' ? value : parsePct(value);
  if (bps === null) return typeof value === 'string' ? `${value}%` : '—';
  return `${formatScaledCanonical(bps, 2)}%`;
}

/**
 * Exact tolerance threshold check from 03-Domain.md:
 * Open WEIGHT case iff abs(V) * 100 > D * p.
 * With V, D in millikilograms (1e-3 kg) and p in basis points (1e-2 %):
 * abs(vMkg) * 10_000 > dMkg * pBps.
 * Equality is strictly IN tolerance.
 */
export function isWithinTolerance(
  varianceMkg: bigint,
  declaredMkg: bigint,
  toleranceBps: bigint
): boolean {
  return absBigInt(varianceMkg) * 10000n <= declaredMkg * toleranceBps;
}

/**
 * Formats exact allowed variance D * p / 100 without rounding down/up.
 * If exact to 3 decimals, shows 3 decimals; otherwise shows trimmed up to 7 decimals.
 */
export function formatExactToleranceKg(declaredMkg: bigint, toleranceBps: bigint): string {
  // declaredMkg * toleranceBps is scaled by 1e3 * 1e4 = 1e7 relative to 1 kg
  const product = declaredMkg * toleranceBps;
  const whole = addGrouping((product / 10_000_000n).toString());
  const fracRaw = (product % 10_000_000n).toString().padStart(7, '0');
  const trimmed = fracRaw.replace(/0+$/, '');
  const frac = trimmed.length <= 3 ? fracRaw.slice(0, 3) : trimmed;
  return `${whole}.${frac} kg`;
}

export interface ReceiptPreview {
  valid: boolean;
  netMkg: bigint;
  varianceMkg: bigint;
  withinTolerance: boolean;
  likelyWeightCase: boolean;
  allowedToleranceDisplay: string;
  exceedsCapacity: boolean;
  excessMkg: bigint;
  remainingAfterMkg: bigint;
}

export function computeReceiptPreview(params: {
  declaredRaw: string;
  grossRaw: string;
  tareRaw: string;
  tolerancePct: string;
  receivableKg: string;
}): ReceiptPreview | null {
  const declaredMkg = parseKg(params.declaredRaw);
  const grossMkg = parseKg(params.grossRaw);
  const tareMkg = parseKg(params.tareRaw);
  const toleranceBps = parsePct(params.tolerancePct);
  const receivableMkg = parseKg(params.receivableKg);

  if (
    declaredMkg === null ||
    grossMkg === null ||
    tareMkg === null ||
    toleranceBps === null ||
    receivableMkg === null
  ) {
    return null;
  }

  if (declaredMkg <= 0n || grossMkg <= 0n || tareMkg <= 0n || grossMkg <= tareMkg) {
    return null;
  }

  const netMkg = grossMkg - tareMkg;
  const varianceMkg = netMkg - declaredMkg;
  const within = isWithinTolerance(varianceMkg, declaredMkg, toleranceBps);
  const exceedsCapacity = netMkg > receivableMkg;
  const excessMkg = exceedsCapacity ? netMkg - receivableMkg : 0n;
  const remainingAfterMkg = exceedsCapacity ? 0n : receivableMkg - netMkg;

  return {
    valid: true,
    netMkg,
    varianceMkg,
    withinTolerance: within,
    likelyWeightCase: !within,
    allowedToleranceDisplay: formatExactToleranceKg(declaredMkg, toleranceBps),
    exceedsCapacity,
    excessMkg,
    remainingAfterMkg,
  };
}

export interface InspectionPreview {
  acceptedMkg: bigint;
  rejectedMkg: bigint;
  result: 'ACCEPTED' | 'MIXED' | 'REJECTED';
  exceedsNet: boolean;
}

export function computeInspectionPreview(
  netKg: string,
  acceptedRaw: string
): InspectionPreview | null {
  const netMkg = parseKg(netKg);
  const acceptedMkg = parseKg(acceptedRaw);
  if (netMkg === null || acceptedMkg === null || acceptedMkg < 0n) return null;

  if (acceptedMkg > netMkg) {
    return {
      acceptedMkg,
      rejectedMkg: 0n,
      result: 'ACCEPTED',
      exceedsNet: true,
    };
  }

  const rejectedMkg = netMkg - acceptedMkg;
  let result: 'ACCEPTED' | 'MIXED' | 'REJECTED';
  if (rejectedMkg === 0n) {
    result = 'ACCEPTED';
  } else if (acceptedMkg === 0n) {
    result = 'REJECTED';
  } else {
    result = 'MIXED';
  }

  return {
    acceptedMkg,
    rejectedMkg,
    result,
    exceedsNet: false,
  };
}

/**
 * Returns integer percentage [0..100] safely using BigInt for CSS progress bars.
 */
export function ratioPercent(part: string | bigint, total: string | bigint): number {
  const p = typeof part === 'bigint' ? part : parseKg(part) ?? 0n;
  const t = typeof total === 'bigint' ? total : parseKg(total) ?? 0n;
  if (t <= 0n || p <= 0n) return 0;
  const pct = (p * 1000n) / t; // tenths of percent
  return Math.min(100, Number(pct) / 10);
}
