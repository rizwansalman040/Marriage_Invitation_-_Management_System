import { useCallback, useEffect, useState } from 'react';
import { hostApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import FamilyCard from './FamilyCard';
import ConfirmDialog from '../ui/ConfirmDialog';
import Pagination from '../ui/Pagination';
import EmptyState from '../ui/EmptyState';
import { Skeleton } from '../ui/Skeleton';

const POLL_MS = 30000;

const STATUS_FILTERS = [
  { value: '', label: 'All responses' },
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'declined', label: 'Declined' },
];

/** Live grouped guest list: one expandable card per family head. */
export default function GuestList({ templates, refreshKey, onChanged, onGoToCreate }) {
  const toast = useToast();
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ invites: [], pagination: { page: 1, pages: 1, total: 0 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const res = await hostApi.listInvites({
          page,
          limit: 20,
          q: q || undefined,
          status: status || undefined,
          templateId: templateId || undefined,
        });
        setData(res);
        setError('');
      } catch (err) {
        // A failed background refresh keeps the current list instead of replacing it with an error.
        if (!silent) setError(getErrorMessage(err));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [page, q, status, templateId]
  );

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  // Live updates: refresh quietly every 30 seconds while the tab is visible.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        load({ silent: true });
        onChanged({ summaryOnly: true });
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load, onChanged]);

  const replaceInvite = (updated) => {
    setData((d) => ({
      ...d,
      invites: d.invites.map((i) => (i._id === updated._id ? { ...updated, template: updated.template || i.template } : i)),
    }));
    onChanged({ summaryOnly: true });
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await hostApi.deleteInvite(toDelete._id);
      toast.success('Family invitation deleted.');
      setToDelete(null);
      load();
      onChanged({ summaryOnly: true });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const filtered = Boolean(q || status || templateId);

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px_200px_auto]">
        <div>
          <label htmlFor="guest-search" className="sr-only">Search families</label>
          <input id="guest-search" type="search" className="input" placeholder="Search by family head" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <div>
          <label htmlFor="guest-status" className="sr-only">Filter by response</label>
          <select id="guest-status" className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            {STATUS_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="guest-template" className="sr-only">Filter by event</label>
          <select id="guest-template" className="input" value={templateId} onChange={(e) => { setTemplateId(e.target.value); setPage(1); }}>
            <option value="">All events</option>
            {templates.map((t) => <option key={t._id} value={t._id}>{t.eventTitle}</option>)}
          </select>
        </div>
        <button type="button" className="btn btn-outline" onClick={() => load()}>Refresh</button>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error} <button type="button" className="font-medium underline" onClick={() => load()}>Try again</button>
        </div>
      )}

      <div className="mt-4">
        {loading ? (
          <div className="space-y-3" role="status" aria-label="Loading families">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)}
          </div>
        ) : data.invites.length === 0 ? (
          <EmptyState
            title={filtered ? 'No families match' : 'No families yet'}
            text={filtered ? 'Try clearing the search or filters.' : 'Create a card for your first family to get started.'}
            action={!filtered && <button type="button" className="btn btn-primary" onClick={onGoToCreate}>Create a family card</button>}
          />
        ) : (
          <ul className="space-y-3">
            {data.invites.map((invite) => (
              <FamilyCard key={invite._id} invite={invite} onChange={replaceInvite} onDelete={setToDelete} />
            ))}
          </ul>
        )}
        <Pagination pagination={data.pagination} onPage={setPage} />
      </div>

      <ConfirmDialog
        open={Boolean(toDelete)}
        danger
        busy={deleting}
        title="Delete this family?"
        message={toDelete ? `${toDelete.familyHeadName} and their RSVP will be removed, and their link will stop working.` : ''}
        confirmLabel="Delete family"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
