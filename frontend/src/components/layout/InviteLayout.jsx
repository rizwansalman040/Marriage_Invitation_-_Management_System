import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { Skeleton } from '../ui/Skeleton';

/**
 * Bare layout for the family head's page: no header, no login lookup, nothing
 * extra to download. Most guests open this on a phone from WhatsApp.
 */
export default function InviteLayout() {
  return (
    <div className="min-h-screen bg-ivory-100">
      <Suspense
        fallback={
          <div className="mx-auto max-w-xl p-4" role="status" aria-label="Loading your invitation">
            <Skeleton className="h-72" />
            <Skeleton className="mt-4 h-8 w-2/3" />
          </div>
        }
      >
        <Outlet />
      </Suspense>
    </div>
  );
}
