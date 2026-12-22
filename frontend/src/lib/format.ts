import type {
  AuditAction,
  CaseKind,
  PoStatus,
  ProgressState,
  ReceiptResult,
  RejectionCode,
  ResolutionOutcome,
  UserRole,
} from './types';

export const REF_PATTERN = /^[A-Z0-9/._-]{1,48}$/;

export function normalizeReference(value: string): string {
  return value.trim().toUpperCase();
}

export function isValidReference(value: string): boolean {
  return REF_PATTERN.test(normalizeReference(value));
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function formatDateTimeIST(iso: string, timezone = 'Asia/Kolkata'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    const formatted = new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${formatted} IST`;
  } catch {
    return iso;
  }
}

export function formatDateOnly(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export const ROLE_LABELS: Record<UserRole, string> = {
  BUYER: 'Buyer',
  STORES: 'Stores',
  QA: 'QA',
};

export const PO_STATUS_LABELS: Record<PoStatus, string> = {
  OPEN: 'Open',
  CLOSED: 'Closed',
};

export const PROGRESS_LABELS: Record<ProgressState, string> = {
  AWAITING_RECEIPT: 'Awaiting receipt',
  INSPECTION_PENDING: 'Inspection pending',
  PARTIALLY_ACCEPTED: 'Partially accepted',
  FULFILLED: 'Fulfilled',
  CLOSED: 'Closed',
};

export const RECEIPT_RESULT_LABELS: Record<ReceiptResult, string> = {
  PENDING: 'Pending QA',
  ACCEPTED: 'Accepted',
  MIXED: 'Mixed',
  REJECTED: 'Rejected',
};

export const CASE_KIND_LABELS: Record<CaseKind, string> = {
  WEIGHT: 'Weight variance',
  QUALITY: 'Quality rejection',
};

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  PO_ISSUED: 'Purchase order issued',
  RECEIPT_POSTED: 'Delivery receipt posted',
  INSPECTION_RECORDED: 'QA inspection recorded',
  CASE_RESOLVED: 'Discrepancy case resolved',
  PO_CLOSED: 'Purchase order closed',
};

export const REJECTION_OPTIONS: Array<{ value: RejectionCode; label: string }> = [
  { value: 'MIXED_MATERIAL', label: 'Segregated mixed material' },
  { value: 'OFF_GRADE', label: 'Off-grade material' },
  { value: 'CONTAMINATION', label: 'Contamination detected' },
  { value: 'SPEC_MISMATCH', label: 'Specification mismatch' },
  { value: 'DAMAGED', label: 'Damaged load' },
  { value: 'OTHER', label: 'Other (describe in note)' },
];

export const RESOLUTION_OPTIONS: Array<{
  value: ResolutionOutcome;
  label: string;
  description: string;
}> = [
  {
    value: 'EXPLAINED',
    label: 'Documented explanation',
    description: 'Cause verified against weighbridge or supplier documentation.',
  },
  {
    value: 'REPLACED',
    label: 'Replacement received',
    description: 'Shortage or rejection covered by a separate verified delivery ticket.',
  },
  {
    value: 'SUPPLIER_CORRECTION',
    label: 'Supplier correction',
    description: 'Credit note or formal commercial correction recorded externally.',
  },
];

export function formatVersionHeader(version: number): string {
  return `"${version}"`;
}
