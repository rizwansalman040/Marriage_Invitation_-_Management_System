import { Component, useEffect } from 'react';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../api/axios';

export class AppErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page py-12">
        <section className="card space-y-3 p-6" role="alert">
          <h1 className="text-2xl">This page couldn’t load</h1>
          <p>Refresh the page to try again. Unsaved changes may be lost.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Refresh page</button>
        </section>
      </main>
    );
  }
}

export function UnexpectedErrorNotice() {
  const toast = useToast();
  useEffect(() => {
    const showError = () => toast.error('Something unexpected happened on this page. Try the action again or refresh the page.');
    const onError = (event) => {
      if (event.target === window) showError();
    };
    const onRejection = (event) => {
      if (event.reason?.code === 'ERR_CANCELED' || event.reason?.name === 'AbortError') return;
      if (event.reason?.normalized) toast.error(getErrorMessage(event.reason));
      else showError();
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [toast]);
  return null;
}
