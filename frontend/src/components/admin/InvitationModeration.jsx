import { useEffect, useState } from 'react';
import { adminApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/axios';
import { formatShortDate } from '../../lib/format';
import ConfirmDialog from '../ui/ConfirmDialog';
import Pagination from '../ui/Pagination';

export default function InvitationModeration() {
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    adminApi.listInvitations({ page, limit: 20 }).then((result) => {
      if (active) setData(result);
    }).catch((err) => {
      if (active) setError(getErrorMessage(err));
    });
    return () => { active = false; };
  }, [page, refresh]);

  async function remove() {
    setRemoving(true);
    try {
      await adminApi.removeInvitation(selected._id);
      setSelected(null);
      if (data.invitations.length === 1 && page > 1) setPage(page - 1);
      else setRefresh((value) => value + 1);
    } catch (err) {
      setSelected(null);
      setError(getErrorMessage(err));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section aria-labelledby="moderation-heading" className="space-y-4">
      <h2 id="moderation-heading" className="text-2xl">Invitation moderation</h2>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {!data && !error && <p role="status">Loading invitations…</p>}
      {data?.invitations.length === 0 && <p>There are no invitations on this page.</p>}
      {data?.invitations.map((invitation) => (
        <article key={invitation._id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h3 className="font-semibold">{invitation.template?.eventTitle || 'Wedding invitation'}</h3>
            <p className="text-sm text-stone-600">{invitation.host?.name || 'Unknown host'} · {formatShortDate(invitation.createdAt)}</p>
            <p className="break-all text-xs text-stone-500">Invitation {invitation._id}</p>
          </div>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setSelected(invitation)}>Remove invitation</button>
        </article>
      ))}
      {data && <Pagination pagination={data.pagination} onPage={setPage} />}
      <ConfirmDialog open={Boolean(selected)} danger busy={removing} title="Remove this invitation?"
        message="The card and its RSVP link will stop working."
        confirmLabel="Remove invitation" onConfirm={remove} onCancel={() => setSelected(null)} />
    </section>
  );
}
