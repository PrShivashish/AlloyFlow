import { ArrowLeft } from 'lucide-react';
import { Link } from '../lib/router';
import { useSession } from '../lib/session';

export function NotFoundPage() {
  const { user } = useSession();
  const target = user ? '/app/orders' : '/';
  const label = user ? 'Go to work queue' : 'Back to home';

  return (
    <div className="mx-auto max-w-md af-panel p-6 sm:p-8">
      <p className="font-mono text-xs text-af-copper">404</p>
      <h1 className="mt-1 text-xl font-semibold tracking-tight text-af-ink">
        Page not found
      </h1>
      <p className="mt-1.5 text-sm leading-relaxed text-af-muted">
        The requested page does not exist or may have moved.
      </p>
      <div className="mt-5">
        <Link to={target} className="af-btn-primary">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{label}</span>
        </Link>
      </div>
    </div>
  );
}
