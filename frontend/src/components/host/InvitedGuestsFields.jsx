import { RELATIONS, relationLabel } from '../../lib/format';
import FormField from '../ui/FormField';

const MAX_MEMBERS = 50;
const MAX_TOTAL = 200;

let counter = 0;
const newMember = (member = {}) => {
  counter += 1;
  return { key: `member-${counter}`, name: member.name || '', relation: member.relation || 'son' };
};

/** Starting value for a new family. */
export const emptyInvited = () => ({ mode: 'members', members: [], total: 2 });

/** Value for an existing family (older families without an invited count start as "enter the total"). */
export function invitedFromInvite(invite) {
  if (invite.invitedMode === 'members') return { mode: 'members', members: invite.invitedMembers.map(newMember), total: 2 };
  return { mode: 'total', members: [], total: invite.invitedTotal || invite.invitedCount || 2 };
}

/** People invited, counting the family head once. */
export const invitedCount = (value) => (value.mode === 'members' ? 1 + value.members.length : Number(value.total) || 0);

/** Field errors for the invited-guests section. */
export function validateInvited(value) {
  if (value.mode === 'members') {
    if (value.members.length > MAX_MEMBERS) return { invited: `You can list at most ${MAX_MEMBERS} members.` };
    if (value.members.some((member) => !member.name.trim())) return { invited: 'Enter a name for every listed member, or remove the empty rows.' };
    return {};
  }
  const total = Number(value.total);
  if (!Number.isInteger(total) || total < 1 || total > MAX_TOTAL) return { invited: `Enter a total from 1 to ${MAX_TOTAL}, including the family head.` };
  return {};
}

/** The fields the API expects. */
export function invitedToPayload(value) {
  return value.mode === 'members'
    ? { invitedMode: 'members', invitedMembers: value.members.map((member) => ({ name: member.name.trim(), relation: member.relation })) }
    : { invitedMode: 'total', invitedTotal: Number(value.total) };
}

/** Two ways to say who is invited from a family: list the members, or enter the total directly. */
export default function InvitedGuestsFields({ value, onChange, error, idPrefix = 'invited' }) {
  const setMode = (mode) => onChange({ ...value, mode });
  const setMember = (key, patch) => onChange({ ...value, members: value.members.map((member) => (member.key === key ? { ...member, ...patch } : member)) });

  return (
    <fieldset className="space-y-3">
      <legend className="label">Who is invited from this family?</legend>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How to enter the family">
        {[['members', 'List family members'], ['total', 'Enter the total directly']].map(([mode, label]) => (
          <label key={mode} className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm ${value.mode === mode ? 'border-maroon-700 bg-maroon-50' : 'border-ivory-300 bg-white'}`}>
            <input type="radio" name={`${idPrefix}-mode`} className="accent-maroon-700" checked={value.mode === mode} onChange={() => setMode(mode)} />
            {label}
          </label>
        ))}
      </div>

      {value.mode === 'members' ? (
        <div className="space-y-2">
          <p className="text-xs text-stone-600">The family head is counted once automatically. Add sons, daughters or anyone else coming with them.</p>
          {value.members.map((member, index) => (
            <div key={member.key} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
              <input className="input" aria-label={`Member ${index + 1} name`} value={member.name} maxLength={80} placeholder="Name" onChange={(event) => setMember(member.key, { name: event.target.value })} />
              <select className="input" aria-label={`Member ${index + 1} relation`} value={member.relation} onChange={(event) => setMember(member.key, { relation: event.target.value })}>
                {RELATIONS.map((relation) => <option key={relation.value} value={relation.value}>{relation.label}</option>)}
              </select>
              <button type="button" className="btn btn-ghost btn-sm text-red-700" onClick={() => onChange({ ...value, members: value.members.filter((item) => item.key !== member.key) })}>Remove</button>
            </div>
          ))}
          <button type="button" className="btn btn-outline btn-sm" disabled={value.members.length >= MAX_MEMBERS} onClick={() => onChange({ ...value, members: [...value.members, newMember()] })}>
            Add a member
          </button>
        </div>
      ) : (
        <FormField id={`${idPrefix}-total`} label="Total guests from this family, including the family head" hint="Use 1 if only the head is invited.">
          <input id={`${idPrefix}-total`} className="input w-28" inputMode="numeric" value={value.total}
            onChange={(event) => onChange({ ...value, total: event.target.value.replace(/\D/g, '').slice(0, 3) })} />
        </FormField>
      )}
      <p className="text-sm font-medium text-stone-800" role="status">Invited from this family: {invitedCount(value)} {invitedCount(value) === 1 ? 'guest' : 'guests'}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      {value.mode === 'members' && value.members.length > 0 && (
        <p className="text-xs text-stone-500">{value.members.map((member) => `${member.name.trim() || '…'} (${relationLabel(member.relation)})`).join(', ')}</p>
      )}
    </fieldset>
  );
}
