import PreviewImage from '../ui/PreviewImage';
import { useState } from 'react';
import { hostApi } from '../../api/endpoints';
import { normalizeError } from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { copyText, formatDate } from '../../lib/format';
import { reportFormErrors } from '../../lib/formErrors';
import CardActions from './CardActions';
import InvitedGuestsFields, { emptyInvited, invitedToPayload, validateInvited } from './InvitedGuestsFields';
import FormField from '../ui/FormField';
import Spinner from '../ui/Spinner';
import EmptyState from '../ui/EmptyState';

/** Create a family link: head name + who is invited + template -> one shareable link (and the family's card). */
export default function CreateFamily({ templates, initialTemplateId, onCreated, onGoToTemplates, onOpenExcel }) {
  const toast = useToast();
  const [form, setForm] = useState({ familyHeadName: '', templateId: initialTemplateId || '', phone: '' });
  const [invited, setInvited] = useState(emptyInvited);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  if (templates.length === 0) {
    return (
      <EmptyState
        title="Create a template first"
        text="Family links are built from a template (your design plus the event details)."
        action={<button type="button" className="btn btn-primary" onClick={onGoToTemplates}>Open template studio</button>}
      />
    );
  }

  const templateId = templates.some((template) => template._id === form.templateId) ? form.templateId : templates[0]._id;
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
      const res = await hostApi.createInvite({ familyHeadName: name, templateId, phone: form.phone.trim(), ...invitedToPayload(invited) });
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
        <FormField id="familyHeadName" label="Family head name" required error={errors.familyHeadName} hint="Printed on the card exactly as you type it.">
          <input id="familyHeadName" className="input" value={form.familyHeadName} onChange={set('familyHeadName')} maxLength={120} placeholder="Mr. & Mrs. Tariq Mahmood & Family" />
        </FormField>
        <InvitedGuestsFields value={invited} onChange={setInvited} error={errors.invited} idPrefix="new-family" />
        <FormField id="templateId" label="Template" required error={errors.templateId}>
          <select id="templateId" className="input" value={templateId} onChange={set('templateId')}>
            {templates.map((t) => (
              <option key={t._id} value={t._id}>{t.eventTitle} ({t.brideName} &amp; {t.groomName}) - {formatDate(t.eventDate)}</option>
            ))}
          </select>
        </FormField>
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
            <PreviewImage src={created.gifUrl} alt={`Invitation card for ${created.familyHeadName}`} loading="lazy" className="w-full rounded-xl border border-ivory-300 bg-ivory-200" />
            <CardActions invite={created} />
            <button type="button" className="btn btn-outline btn-sm" onClick={onOpenExcel}>Connect RSVP list to Excel</button>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-gold-400 bg-ivory-50 p-8 text-center text-sm text-stone-600">
            The family link and its card will appear here.
          </div>
        )}
      </div>
    </div>
  );
}
