import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../api/endpoints';
import { getErrorMessage } from '../api/axios';
import { useToast } from '../context/ToastContext';
import { formatShortDate } from '../lib/format';
import useDocumentTitle from '../hooks/useDocumentTitle';
import StatusBadge from '../components/ui/StatusBadge';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import Pagination from '../components/ui/Pagination';
import EmptyState from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';

const STATUS_FILTERS = [
  { value: '', label: 'All statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'blocked', label: 'Blocked' },
];

export default function AdminDashboard() {
  useDocumentTitle('Admin');
  const toast = useToast();

  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ hosts: [], pagination: { page: 1, pages: 1, total: 0 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Wait until the admin stops typing before searching.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await adminApi.listHosts({ page, limit: 20, q: q || undefined, status: status || undefined }));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, q, status]);

  useEffect(() => {
    load();
  }, [load]);

  const changeStatus = async (host, next) => {
    setBusyId(host._id);
    try {
      const res = await adminApi.setHostStatus(host._id, next);
      setData((d) => ({ ...d, hosts: d.hosts.map((h) => (h._id === host._id ? { ...h, status: res.host.status } : h)) }));
      toast.success(`${host.name} is now ${next}.`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyId('');
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await adminApi.deleteHost(toDelete._id);
      toast.success(`${toDelete.name} and all their data were removed.`);
      setToDelete(null);
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page">
      <h1 className="text-3xl">Host administration</h1>
      <p className="mt-1 text-sm text-stone-600">
        Approve, block or remove hosts. For privacy, this screen shows only counts: never family names, members or phone numbers.
      </p>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <div className="flex-1">
          <label htmlFor="host-search" className="sr-only">Search hosts</label>
          <input id="host-search" type="search" className="input" placeholder="Search by name or email" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <div>
          <label htmlFor="host-status" className="sr-only">Filter by status</label>
          <select id="host-status" className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            {STATUS_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error} <button type="button" className="font-medium underline" onClick={load}>Try again</button>
        </div>
      )}

      <div className="mt-4">
        {loading ? (
          <div className="space-y-2" role="status" aria-label="Loading hosts">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}
          </div>
        ) : data.hosts.length === 0 ? (
          <EmptyState title="No hosts found" text="Hosts appear here after they register. Try clearing the search or filter." />
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-ivory-300 bg-ivory-50 text-xs uppercase tracking-wide text-stone-600">
                <tr>
                  <th scope="col" className="px-4 py-3">Host</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Registered</th>
                  <th scope="col" className="px-4 py-3 text-right">Invites</th>
                  <th scope="col" className="px-4 py-3 text-right">Guests</th>
                  <th scope="col" className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.hosts.map((host) => (
                  <tr key={host._id} className="border-b border-ivory-200 last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium text-stone-900">{host.name}</div>
                      <div className="text-xs text-stone-500">{host.email}</div>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={host.status} /></td>
                    <td className="px-4 py-3 text-stone-600">{formatShortDate(host.createdAt)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{host.inviteCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{host.participantCount}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-2">
                        {host.status !== 'approved' && (
                          <button type="button" className="btn btn-emerald btn-sm" disabled={busyId === host._id} onClick={() => changeStatus(host, 'approved')}>
                            {host.status === 'blocked' ? 'Unblock' : 'Approve'}
                          </button>
                        )}
                        {host.status !== 'blocked' && (
                          <button type="button" className="btn btn-outline btn-sm" disabled={busyId === host._id} onClick={() => changeStatus(host, 'blocked')}>
                            Block
                          </button>
                        )}
                        <button type="button" className="btn btn-danger btn-sm" disabled={busyId === host._id} onClick={() => setToDelete(host)}>
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination pagination={data.pagination} onPage={setPage} />
      </div>

      <ConfirmDialog
        open={Boolean(toDelete)}
        danger
        busy={deleting}
        title="Remove this host?"
        message={toDelete ? `This permanently deletes ${toDelete.name}, their templates, all family invitations and uploaded images. It cannot be undone.` : ''}
        confirmLabel="Remove host"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
