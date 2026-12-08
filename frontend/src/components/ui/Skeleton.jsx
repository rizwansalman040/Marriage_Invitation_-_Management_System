import Spinner from './Spinner';

/** A pulsing placeholder block. */
export function Skeleton({ className = '' }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-ivory-300/70 ${className}`} />;
}

/** Generic page placeholder shown while a lazy page loads. */
export function PageSkeleton() {
  return (
    <div className="page" role="status" aria-label="Loading">
      <Skeleton className="mb-4 h-9 w-1/3" />
      <Skeleton className="mb-3 h-5 w-2/3" />
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="mt-6 h-64" />
    </div>
  );
}

/** Centered spinner used while the session is being checked. */
export function FullPageLoader() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-label="Loading">
      <Spinner className="h-8 w-8 text-maroon-700" />
    </div>
  );
}
