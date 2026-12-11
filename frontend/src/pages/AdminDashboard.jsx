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
import InvitationModeration from '../components/admin/InvitationModeration';
import TemplateStudio from '../components/host/TemplateStudio';
import SharedMedia from '../components/host/SharedMedia';

const STATUS_FILTERS = [
  { value: '', label: 'All statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'deleted', label: 'Trash' },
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
  const [summary, setSummary] = useState(null);
  const [section, setSection] = useState('hosts');
  const [templates, setTemplates] = useState([]);
  const [templateError, setTemplateError] = useState('');
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const loadTemplates = useCallback(async () => {
    setTemplatesLoading(true);
    setTemplateError('');
    try {
      const result = await adminApi.listTemplates({ limit: 50 });
      setTemplates(result.templates);
    } catch (error) {
      setTemplateError(getErrorMessage(error));
    } finally {
      setTemplatesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'templates') loadTemplates();
  }, [section, loadTemplates]);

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
      const [result, dashboard] = await Promise.all([
        adminApi.listHosts({ page, limit: 20, q: q || undefined, status: status || undefined }),
        adminApi.getSummary(),
      ]);
      setData(result);
      setSummary(dashboard.summary);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, q, status]);

  useEffect(() => {
    if (section === 'hosts') load();
  }, [load, section]);

  const changeStatus = async (host, next) => {
    setBusyId(host._id);
    try {
      await adminApi.setHostStatus(host._id, next);
      await load();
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
      const remove = toDelete.status === 'deleted' ? adminApi.permanentlyDeleteHost : adminApi.deleteHost;
      const result = await remove(toDelete._id);
      toast.success(result.message);
      setToDelete(null);
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page grid gap-6 md:grid-cols-[180px_minmax(0,1fr)]">
      <nav aria-label="Administration" className="flex flex-wrap gap-2 md:flex-col">
        <button type="button" className={`btn ${section === 'hosts' ? 'btn-primary' : 'btn-outline'}`}
          aria-current={section === 'hosts' ? 'page' : undefined} onClick={() => setSection('hosts')}>Hosts</button>
        <button type="button" className={`btn ${section === 'invitations' ? 'btn-primary' : 'btn-outline'}`}
          aria-current={section === 'invitations' ? 'page' : undefined} onClick={() => setSection('invitations')}>Invitations</button>
        <button type="button" className={`btn ${section === 'templates' ? 'btn-primary' : 'btn-outline'}`}
          aria-current={section === 'templates' ? 'page' : undefined} onClick={() => setSection('templates')}>Templates</button>
        <button type="button" className={`btn ${section === 'media' ? 'btn-primary' : 'btn-outline'}`}
          aria-current={section === 'media' ? 'page' : undefined} onClick={() => setSection('media')}>Shared media</button>
      </nav>
      {section === 'templates' && (
        <section>
          {templateError && <p role="alert" className="mb-3 text-red-700">{templateError}</p>}
          {templatesLoading && <p role="status" className="mb-3 text-sm">Loading templates…</p>}
          <TemplateStudio templates={templates} onChanged={loadTemplates} templateApi={adminApi} />
        </section>
      )}
      {section === 'invitations' && <InvitationModeration />}
      {section === 'media' && <SharedMedia api={adminApi} />}
      {section === 'hosts' && (
      <section>
      <h1 className="text-3xl">Host administration</h1>
      <p className="mt-1 text-sm text-stone-600">
        New registrations appear under Pending. Already approved hosts can be blocked here.
      </p>
      {summary && (
        <dl className="mt-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[['Users', 'users'], ['Pending approvals', 'pending'], ['Blocked users', 'blocked'], ['Invitations', 'invitations'], ['Guests', 'guests']].map(([label, key]) => (
            <div key={key} className="card p-4">
              <dt className="text-sm text-stone-600">{label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{summary[key]}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button type="button" className="btn btn-outline" aria-pressed={status === 'pending'} onClick={() => {
          setSearchInput('');
          setQ('');
          setPage(1);
          setStatus('pending');
        }}>Pending approvals{summary ? ` (${summary.pending})` : ''}</button>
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
          <EmptyState title={status === 'pending' && !q ? 'No hosts waiting for approval' : 'No hosts found'}
            text={status === 'pending' && !q ? 'New signups will appear here with an Approve button.' : 'Try clearing the search or filter.'} />
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-ivory-300 bg-ivory-50 text-xs uppercase tracking-wide text-stone-600">
                <tr>
                  <th scope="col" className="px-4 py-3">Host</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="hidden px-4 py-3 xl:table-cell">Registered</th>
                  <th scope="col" className="hidden px-4 py-3 text-right xl:table-cell">Invites</th>
                  <th scope="col" className="hidden px-4 py-3 text-right xl:table-cell">Guests</th>
                  <th scope="col" className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.hosts.map((host) => (
                  <tr key={host._id} className="border-b border-ivory-200 last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium text-stone-900">{host.name}</div>
                      <div className="break-all text-xs text-stone-500">{host.email}</div>
                      <details className="mt-1 text-xs text-stone-600 xl:hidden">
                        <summary className="cursor-pointer">Host details</summary>
                        <p>Registered {formatShortDate(host.createdAt)}</p>
                        <p>{host.inviteCount} invitations · {host.participantCount} guests</p>
                      </details>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={host.status} /></td>
                    <td className="hidden px-4 py-3 text-stone-600 xl:table-cell">{formatShortDate(host.createdAt)}</td>
                    <td className="hidden px-4 py-3 text-right tabular-nums xl:table-cell">{host.inviteCount}</td>
                    <td className="hidden px-4 py-3 text-right tabular-nums xl:table-cell">{host.participantCount}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-2">
                        {host.status !== 'approved' && host.status !== 'deleted' && (
                          <button type="button" className="btn btn-emerald btn-sm" disabled={busyId === host._id} onClick={() => changeStatus(host, 'approved')}>
                            {host.status === 'blocked' ? 'Unblock' : 'Approve'}
                          </button>
                        )}
                        {host.status === 'pending' && (
                          <button type="button" className="btn btn-outline btn-sm" disabled={busyId === host._id} onClick={() => changeStatus(host, 'rejected')}>
                            Reject
                          </button>
                        )}
                        {host.status === 'approved' && (
                          <button type="button" className="btn btn-outline btn-sm" disabled={busyId === host._id} onClick={() => changeStatus(host, 'blocked')}>
                            Block
                          </button>
                        )}
                        <button type="button" className="btn btn-danger btn-sm" disabled={busyId === host._id} onClick={() => setToDelete(host)}>
                          {host.status === 'deleted' ? 'Delete permanently' : 'Move to trash'}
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
        title={toDelete?.status === 'deleted' ? 'Permanently delete this host?' : 'Move this host to trash?'}
        message={toDelete?.status === 'deleted' ? `This permanently deletes ${toDelete.name}, their templates and family invitations.` : 'This suspends access to the account and its RSVP pages.'}
        confirmLabel={toDelete?.status === 'deleted' ? 'Delete permanently' : 'Move to trash'}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
      </section>
      )}
    </div>
  );
}
