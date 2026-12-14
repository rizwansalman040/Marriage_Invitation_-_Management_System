import { useState } from 'react';
import { hostApi } from '../../api/endpoints';
import { normalizeError } from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { copyText } from '../../lib/format';
import { reportFormErrors } from '../../lib/formErrors';
import InvitedGuestsFields, { emptyInvited, invitedToPayload, validateInvited } from './InvitedGuestsFields';
import FormField from '../ui/FormField';
import Spinner from '../ui/Spinner';

export default function CreateFamily({ onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ familyHeadName: '', phone: '' });
  const [invited, setInvited] = useState(emptyInvited);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setServerError('');
    const next = { ...validateInvited(invited) };
    const name = form.familyHeadName.trim();
    if (!name) next.familyHeadName = 'Enter the family head’s name before creating the link.';
    else if (name.length < 2) next.familyHeadName = 'Enter at least two characters for the family head’s name.';
    if (form.phone && !/^[0-9+()\-\s]*$/.test(form.phone)) next.phone = 'Use digits, spaces, + ( ) and - only.';
    setErrors(next);
    if (reportFormErrors(formElement, next, toast.error)) return;

    setBusy(true);
    try {
      const res = await hostApi.createInvite({ familyHeadName: name, phone: form.phone.trim(), ...invitedToPayload(invited) });
      setCreated(res.invite);
      setForm((f) => ({ ...f, familyHeadName: '', phone: '' }));
      setInvited(emptyInvited());
      onCreated();
    } catch (err) {
      const normalized = normalizeError(err);
      setErrors((current) => ({ ...current, ...normalized.fieldErrors }));
      setServerError(normalized.message);
      reportFormErrors(formElement, normalized.fieldErrors, toast.error);
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    const ok = await copyText(created.inviteLink);
    if (ok) toast.success('Family link copied.');
    else toast.error('Could not copy. Select the link and copy it manually.');
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={handleSubmit} noValidate className="card space-y-4 p-5">
        <h2 className="text-2xl">New family link</h2>
        <p className="text-sm">Enter the family head’s name and who is invited. You get one private link to share with the family.</p>
        {serverError && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{serverError}</div>
        )}
        <FormField id="familyHeadName" label="Family head name" required error={errors.familyHeadName}>
          <input id="familyHeadName" className="input" value={form.familyHeadName} onChange={set('familyHeadName')} maxLength={120} placeholder="Mr. & Mrs. Tariq Mahmood & Family" />
        </FormField>
        <InvitedGuestsFields value={invited} onChange={setInvited} error={errors.invited} idPrefix="new-family" />
        <FormField id="phone" label="Phone (optional)" error={errors.phone} hint="Only for your own reference.">
          <input id="phone" inputMode="tel" className="input" value={form.phone} onChange={set('phone')} maxLength={20} />
        </FormField>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy && <Spinner />}
          Create family link
        </button>
      </form>

      <div>
        {created ? (
          <div className="card space-y-4 p-5">
            <h2 className="text-2xl" role="status">Family link ready for {created.familyHeadName}</h2>
            <div>
              <label htmlFor="new-link" className="label">Family link</label>
              <div className="flex gap-2">
                <input id="new-link" readOnly value={created.inviteLink} className="input" onFocus={(e) => e.target.select()} />
                <button type="button" className="btn btn-primary" onClick={copyLink}>Copy link</button>
              </div>
              <p className="mt-2 text-sm">
                Invited: <strong>{created.invitedCount} {created.invitedCount === 1 ? 'guest' : 'guests'}</strong>. Share this link with {created.familyHeadName}.
                It opens their page, where they confirm who is coming.
              </p>
              <a className="btn btn-outline btn-sm mt-2" href={`${created.inviteLink}#rsvp-heading`} target="_blank" rel="noreferrer">Open the family’s page</a>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-gold-400 bg-ivory-50 p-8 text-center text-sm text-stone-600">
            The family link will appear here.
          </div>
        )}
      </div>
    </div>
  );
}
