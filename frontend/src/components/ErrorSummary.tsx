import { AlertCircle, AlertTriangle } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

export interface ErrorSummaryItem {
  fieldId?: string;
  label?: string;
  message: string;
}

interface ErrorSummaryProps {
  title?: string;
  message?: string;
  items?: ErrorSummaryItem[];
  requestId?: string | null;
  tone?: 'danger' | 'warning';
  autoFocus?: boolean;
  actions?: ReactNode;
}

export function ErrorSummary({
  title = 'Please review the following',
  message,
  items = [],
  requestId,
  tone = 'danger',
  autoFocus = true,
  actions,
}: ErrorSummaryProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (autoFocus && containerRef.current) {
      containerRef.current.focus();
    }
  }, [autoFocus, title, message, items.length]);

  const wrapperClass =
    tone === 'warning'
      ? 'af-note-copper border border-af-copper-border'
      : 'af-note-error border border-af-error-border';
  const Icon = tone === 'warning' ? AlertTriangle : AlertCircle;
  const linkClass =
    tone === 'warning'
      ? 'text-af-copper-ink underline underline-offset-2 hover:text-af-ink'
      : 'text-af-error underline underline-offset-2 hover:text-af-ink';

  return (
    <div
      ref={containerRef}
      role="alert"
      tabIndex={-1}
      className={`text-sm outline-none ${wrapperClass}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="font-semibold text-af-ink">{title}</p>
          {message && <p className="leading-relaxed">{message}</p>}
          {items.length > 0 && (
            <ul className="list-disc space-y-1 pl-4">
              {items.map((item, idx) => (
                <li key={`${item.fieldId ?? 'general'}-${idx}`}>
                  {item.fieldId ? (
                    <a
                      href={`#${item.fieldId}`}
                      onClick={(e) => {
                        e.preventDefault();
                        const target = document.getElementById(item.fieldId!);
                        if (target) {
                          target.focus();
                          if (typeof target.scrollIntoView === 'function') {
                            target.scrollIntoView({ block: 'center', behavior: 'auto' });
                          }
                        }
                      }}
                      className={linkClass}
                    >
                      {item.label ? `${item.label}: ` : ''}
                      {item.message}
                    </a>
                  ) : (
                    <span>
                      {item.label ? `${item.label}: ` : ''}
                      {item.message}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {requestId && (
            <p className="pt-0.5 font-mono text-xs text-af-muted break-all">
              Reference ID: {requestId}
            </p>
          )}
          {actions && <div className="flex flex-wrap gap-2 pt-1.5">{actions}</div>}
        </div>
      </div>
    </div>
  );
}
