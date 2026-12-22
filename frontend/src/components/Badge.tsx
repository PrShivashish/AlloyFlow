import { AlertTriangle, Check, Clock, Lock, Minus, Scale } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  CASE_KIND_LABELS,
  PO_STATUS_LABELS,
  PROGRESS_LABELS,
  RECEIPT_RESULT_LABELS,
  ROLE_LABELS,
} from '../lib/format';
import type {
  CaseKind,
  CaseStatus,
  PoStatus,
  ProgressState,
  ReceiptResult,
  UserRole,
} from '../lib/types';

function Tag({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-ticket border px-2 py-0.5 text-xs font-medium leading-4 ${className}`}
    >
      {children}
    </span>
  );
}

export function RoleBadge({
  role,
  onDark = false,
}: {
  role: UserRole;
  onDark?: boolean;
}) {
  if (onDark) {
    const styles: Record<UserRole, string> = {
      BUYER: 'border-af-inverse-rule bg-af-inverse-plate text-af-inverse-ink',
      STORES: 'border-af-inverse-rule bg-af-inverse-plate text-af-inverse-muted',
      QA: 'border-af-copper-bright/50 bg-af-inverse-plate text-af-copper-bright',
    };
    return <Tag className={styles[role]}>{ROLE_LABELS[role]}</Tag>;
  }
  const styles: Record<UserRole, string> = {
    BUYER: 'border-af-primary-border bg-af-primary-soft text-af-primary-ink',
    STORES: 'border-af-info-border bg-af-info-soft text-af-info-ink',
    QA: 'border-af-copper-border bg-af-copper-soft text-af-copper-ink',
  };
  return <Tag className={styles[role]}>{ROLE_LABELS[role]}</Tag>;
}

export function PoStatusBadge({ status }: { status: PoStatus }) {
  if (status === 'CLOSED') {
    return (
      <Tag className="border-af-line bg-af-subtle text-af-muted">
        <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
        {PO_STATUS_LABELS[status]}
      </Tag>
    );
  }
  return (
    <Tag className="border-af-primary-border bg-af-primary-soft text-af-primary-ink">
      {PO_STATUS_LABELS[status]}
    </Tag>
  );
}

export function ProgressBadge({ progress }: { progress: ProgressState }) {
  const styles: Record<ProgressState, string> = {
    AWAITING_RECEIPT: 'border-af-line bg-af-subtle text-af-muted',
    INSPECTION_PENDING: 'border-af-copper-border bg-af-copper-soft text-af-copper-ink',
    PARTIALLY_ACCEPTED: 'border-af-info-border bg-af-info-soft text-af-info-ink',
    FULFILLED: 'border-af-primary-border bg-af-primary-soft text-af-primary-ink',
    CLOSED: 'border-af-line bg-af-subtle text-af-muted',
  };
  return (
    <Tag className={styles[progress]}>
      {progress === 'FULFILLED' && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {progress === 'INSPECTION_PENDING' && (
        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
      {progress === 'CLOSED' && <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {PROGRESS_LABELS[progress]}
    </Tag>
  );
}

export function ReceiptResultBadge({ result }: { result: ReceiptResult }) {
  const styles: Record<ReceiptResult, string> = {
    PENDING: 'border-af-copper-border bg-af-copper-soft text-af-copper-ink',
    ACCEPTED: 'border-af-primary-border bg-af-primary-soft text-af-primary-ink',
    MIXED: 'border-af-copper-border bg-af-copper-soft text-af-copper-ink',
    REJECTED: 'border-af-error-border bg-af-error-soft text-af-error',
  };
  return (
    <Tag className={styles[result]}>
      {result === 'ACCEPTED' && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {result === 'PENDING' && <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {(result === 'MIXED' || result === 'REJECTED') && (
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
      {RECEIPT_RESULT_LABELS[result]}
    </Tag>
  );
}

export function CaseKindBadge({ kind }: { kind: CaseKind }) {
  const styles: Record<CaseKind, string> = {
    WEIGHT: 'border-af-copper-border bg-af-copper-soft text-af-copper-ink',
    QUALITY: 'border-af-error-border bg-af-error-soft text-af-error',
  };
  return (
    <Tag className={styles[kind]}>
      {kind === 'WEIGHT' ? (
        <Scale className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : (
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
      {CASE_KIND_LABELS[kind]}
    </Tag>
  );
}

export function CaseStatusBadge({ status }: { status: CaseStatus }) {
  if (status === 'RESOLVED') {
    return (
      <Tag className="border-af-primary-border bg-af-primary-soft text-af-primary-ink">
        <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
        Resolved
      </Tag>
    );
  }
  return (
    <Tag className="border-af-copper-border bg-af-copper-soft text-af-copper-ink">
      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
      Open
    </Tag>
  );
}

export function OpenCasesBadge({ count }: { count: number }) {
  if (count <= 0) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-normal text-af-faint tabular-nums">
        <Minus className="h-3 w-3 shrink-0" aria-hidden="true" />
        0 open cases
      </span>
    );
  }
  return (
    <Tag className="border-af-copper-border bg-af-copper-soft font-semibold text-af-copper-ink tabular-nums">
      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
      {count} open {count === 1 ? 'case' : 'cases'}
    </Tag>
  );
}
