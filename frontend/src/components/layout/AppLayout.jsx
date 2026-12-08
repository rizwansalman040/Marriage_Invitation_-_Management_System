import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import Navbar from './Navbar';
import Footer from './Footer';
import { PageSkeleton } from '../ui/Skeleton';
import { useAuth } from '../../context/AuthContext';

/** Header + page + footer for every page except the public invitation. */
export default function AppLayout() {
  const { sessionNotice, clearNotice } = useAuth();
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <Navbar />
      {sessionNotice && (
        <div role="alert" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
          {sessionNotice}{' '}
          <button type="button" onClick={clearNotice} className="font-medium underline">Dismiss</button>
        </div>
      )}
      <main id="main" className="flex-1">
        <Suspense fallback={<PageSkeleton />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
