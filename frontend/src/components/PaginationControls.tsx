import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationControlsProps {
  page: number;
  pageSize: number;
  totalCount: number;
  onPageChange: (nextPage: number) => void;
  loading?: boolean;
  ariaLabel: string;
}

export function PaginationControls({
  page,
  pageSize,
  totalCount,
  onPageChange,
  loading = false,
  ariaLabel,
}: PaginationControlsProps) {
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  if (totalCount <= pageSize && page <= 1) {
    return null;
  }

  const start = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(totalCount, page * pageSize);

  return (
    <nav
      aria-label={ariaLabel}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-af-line bg-af-paper px-4 py-3 text-xs text-af-muted sm:px-5"
    >
      <div className="tabular-nums">
        Page <span className="font-semibold text-af-ink">{page}</span> of{' '}
        <span className="font-semibold text-af-ink">{totalPages}</span>
        {totalCount > 0 && (
          <>
            {' '}
            <span className="text-af-faint">({start}–{end} of {totalCount})</span>
          </>
        )}
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1 || loading}
          onClick={() => onPageChange(page - 1)}
          aria-label={`Previous page (${ariaLabel})`}
          className="af-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Previous
        </button>
        <button
          type="button"
          disabled={page >= totalPages || loading}
          onClick={() => onPageChange(page + 1)}
          aria-label={`Next page (${ariaLabel})`}
          className="af-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
