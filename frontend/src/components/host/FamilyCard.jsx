import PreviewImage from '../ui/PreviewImage';
import { useState } from 'react';
import { hostApi } from '../../api/endpoints';
import { normalizeError } from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { copyText, relationLabel } from '../../lib/format';
import CardActions from './CardActions';
import InvitedGuestsFields, { invitedFromInvite, invitedToPayload, validateInvited } from './InvitedGuestsFields';
import StatusBadge from '../ui/StatusBadge';
import Spinner from '../ui/Spinner';

/** One family in the live guest list: expandable, with its members, link and controls. */
export default function FamilyCard({ invite, onChange, onDelete }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ familyHeadName: invite.familyHeadName, phone: invite.phone });
  const [invitedDraft, setInvitedDraft] = useState(() => invitedFromInvite(invite));
  const [draftError, setDraftError] = useState('');
  const [invitedError, setInvitedError] = useState('');

  const run = async (name, action, successMessage) => {
    setBusy(name);
    try {
      const res = await action();
      if (res && res.invite) onChange(res.invite);
      if (successMessage) toast.success(successMessage);
      return true;
    } catch (err) {
      toast.error(normalizeError(err).message);
      return false;
    } finally {
      setBusy('');
    }
  };

  const toggleLock = () =>
    run('lock', () => hostApi.setLock(invite._id, !invite.isLocked), invite.isLocked ? 'RSVP unlocked.' : 'RSVP locked.');

  const regenerate = () => run('card', () => hostApi.regenerateCard(invite._id), 'Card regenerated.');

  const saveEdit = async (event) => {
    event.preventDefault();
    if (draft.familyHeadName.trim().length < 2) {
      setDraftError('Enter the family head name.');
      return;
    }
    setDraftError('');
    const invitedProblem = validateInvited(invitedDraft).invited;
    setInvitedError(invitedProblem || '');
    if (invitedProblem) return;
    const ok = await run(
      'edit',
      () => hostApi.updateInvite(invite._id, { familyHeadName: draft.familyHeadName.trim(), phone: draft.phone.trim(), ...invitedToPayload(invitedDraft) }),
      'Family updated. The link you shared still works.'
    );
    if (ok) setEditing(false);
  };

  const copyLink = async () => {
    const ok = await copyText(invite.inviteLink);
    if (ok) toast.success('Family link copied.');
    else toast.error('Could not copy. Select the link and copy it manually.');
  };

  const panelId = `family-${invite._id}`;
  const eventTitle = invite.template && invite.template.eventTitle;

  return (
    <li className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          <span aria-hidden="true" className={`inline-block text-maroon-700 transition-transform ${open ? 'rotate-90' : ''}`}>&#9656;</span>
          <span className="min-w-0">
            <span className="block truncate font-medium text-stone-900">{invite.familyHeadName}</span>
            <span className="block text-xs text-stone-500">{eventTitle}</span>
          </span>
        </button>
        <div className="flex items-center gap-2">
          {invite.isLocked && <span className="badge badge-locked">Locked</span>}
          <StatusBadge status={invite.rsvpStatus} />
          <span className="min-w-[7rem] text-right text-sm tabular-nums text-maroon-800">
            <span className="block font-semibold">{invite.attendingCount} confirmed</span>
            <span className="block text-xs text-stone-500">{invite.invitedCount === null ? 'invited: not set' : `${invite.invitedCount} invited`}</span>
          </span>
        </div>
      </div>

      {open && (
        <div id={panelId} className="space-y-4 border-t border-ivory-300 bg-ivory-50 p-4">
          <div>
            <h3 className="text-base">Invited</h3>
            <p className="mt-1 text-sm text-stone-700">
              {invite.invitedCount === null
                ? 'You have not entered how many people are invited from this family. Use Edit family to add it.'
                : <>{invite.invitedCount} {invite.invitedCount === 1 ? 'guest' : 'guests'} invited
                  {invite.invitedMode === 'members' && invite.invitedMembers.length > 0 && <>: {invite.familyHeadName}, {invite.invitedMembers.map((m) => `${m.name} (${relationLabel(m.relation)})`).join(', ')}</>}
                  {invite.invitedMode === 'total' && ' (total including the family head)'}.</>}
            </p>
          </div>

          <div>
            <h3 className="text-base">Response (confirmed by the family)</h3>
            {invite.rsvpStatus === 'pending' && <p className="mt-1 text-sm text-stone-600">No response yet.</p>}
            {invite.rsvpStatus === 'declined' && <p className="mt-1 text-sm text-stone-600">This family will not attend.</p>}
            {invite.rsvpStatus === 'confirmed' && invite.rsvpMode === 'quick' && (
              <p className="mt-1 text-sm text-stone-700">Quick count: <strong>{invite.totalCount}</strong> guests in total (including the head).</p>
            )}
            {invite.rsvpStatus === 'confirmed' && invite.rsvpMode === 'detailed' && (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[320px] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-stone-500">
                    <tr><th scope="col" className="py-1 pr-3">Name</th><th scope="col" className="py-1 pr-3">Relation</th><th scope="col" className="py-1 text-right">Kids</th></tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-ivory-300">
                      <td className="py-1.5 pr-3 font-medium">{invite.familyHeadName}</td>
                      <td className="py-1.5 pr-3">Head</td>
                      <td className="py-1.5 text-right">&ndash;</td>
                    </tr>
                    {invite.members.map((m, index) => (
                      <tr key={`${m.name}-${index}`} className="border-t border-ivory-300">
                        <td className="py-1.5 pr-3">{m.name}</td>
                        <td className="py-1.5 pr-3">{relationLabel(m.relation)}</td>
                        <td className="py-1.5 text-right tabular-nums">{m.kidsCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
            {invite.gifUrl ? (
              <PreviewImage src={invite.gifUrl} alt={`Card for ${invite.familyHeadName}`} loading="lazy" className="w-full rounded-lg border border-ivory-300 bg-ivory-200" />
            ) : (
              <div className="rounded-lg border border-dashed border-ivory-300 p-4 text-sm text-stone-500">No card yet.</div>
            )}
            <div className="space-y-3">
              <div>
                <label htmlFor={`link-${invite._id}`} className="label">Family link</label>
                <div className="flex gap-2">
                  <input id={`link-${invite._id}`} readOnly value={invite.inviteLink} className="input" onFocus={(e) => e.target.select()} />
                  <button type="button" className="btn btn-primary btn-sm" onClick={copyLink}>Copy</button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <CardActions invite={invite} />
                <a className="btn btn-outline btn-sm" href={`${invite.inviteLink}#rsvp-heading`} target="_blank" rel="noopener noreferrer">Open guest RSVP form</a>
                <button type="button" className="btn btn-outline btn-sm" onClick={regenerate} disabled={busy === 'card'}>
                  {busy === 'card' && <Spinner />}Regenerate card
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing((e) => !e)}>
                  {editing ? 'Cancel edit' : 'Edit family'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm text-red-700" onClick={() => onDelete(invite)}>Delete</button>
              </div>

              <label className="flex cursor-pointer items-center gap-3 text-sm">
                <input type="checkbox" className="h-5 w-5 accent-maroon-700" checked={invite.isLocked} onChange={toggleLock} disabled={busy === 'lock'} />
                <span>
                  <span className="font-medium">Lock RSVP</span>
                  <span className="block text-xs text-stone-500">Locked families can still see their card but cannot change their answer.</span>
                </span>
              </label>

              {editing && (
                <form onSubmit={saveEdit} noValidate className="grid gap-3 rounded-lg border border-ivory-300 bg-white p-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor={`name-${invite._id}`} className="label">Family head name</label>
                    <input id={`name-${invite._id}`} className="input" value={draft.familyHeadName} maxLength={120} onChange={(e) => setDraft((d) => ({ ...d, familyHeadName: e.target.value }))} />
                    {draftError && <p className="field-error" role="alert">{draftError}</p>}
                  </div>
                  <div>
                    <label htmlFor={`phone-${invite._id}`} className="label">Phone</label>
                    <input id={`phone-${invite._id}`} className="input" value={draft.phone} maxLength={20} onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))} />
                  </div>
                  <div className="sm:col-span-2">
                    <InvitedGuestsFields value={invitedDraft} onChange={setInvitedDraft} error={invitedError} idPrefix={`edit-${invite._id}`} />
                    <p className="mt-2 text-xs text-stone-500">Changing the name or the guests never changes the link you already shared.</p>
                  </div>
                  <div className="flex items-end">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={busy === 'edit'}>
                      {busy === 'edit' && <Spinner />}Save
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </li>
  );
}
