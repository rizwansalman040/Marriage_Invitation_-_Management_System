import PreviewImage from '../ui/PreviewImage';
import { useState } from 'react';
import { hostApi } from '../../api/endpoints';
import { normalizeError } from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { copyText, formatDate } from '../../lib/format';
import { reportFormErrors } from '../../lib/formErrors';
import CardActions from './CardActions';
import FormField from '../ui/FormField';
import Spinner from '../ui/Spinner';
import EmptyState from '../ui/EmptyState';

/** Create a family card: head name + template -> personalized card and invite link. */
export default function CreateFamily({ templates, initialTemplateId, onCreated, onGoToTemplates, onOpenExcel }) {
  const toast = useToast();
  const [form, setForm] = useState({ familyHeadName: '', templateId: initialTemplateId || '', phone: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  if (templates.length === 0) {
    return (
      <EmptyState
        title="Create a template first"
        text="Family cards are built from a template (your artwork plus the event details)."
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
    const next = {};
    const name = form.familyHeadName.trim();
    if (!name) next.familyHeadName = 'Enter the family head’s name before generating the card.';
    else if (name.length < 2) next.familyHeadName = 'Enter at least two characters for the family head’s name.';
    if (form.phone && !/^[0-9+()\-\s]*$/.test(form.phone)) next.phone = 'Use digits, spaces, + ( ) and - only.';
    setErrors(next);
    if (reportFormErrors(formElement, next, toast.error)) return;

    setBusy(true);
    try {
      const res = await hostApi.createInvite({ familyHeadName: name, templateId, phone: form.phone.trim() });
      setCreated(res.invite);
      setForm((f) => ({ ...f, familyHeadName: '', phone: '' }));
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
    if (ok) toast.success('Invite link copied.');
    else toast.error('Could not copy. Select the link and copy it manually.');
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={handleSubmit} noValidate className="card space-y-4 p-5">
        <h2 className="text-2xl">New family card</h2>
        <p className="text-sm">Enter the family head’s name to create their personalized card and private RSVP link.</p>
        {serverError && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{serverError}</div>
        )}
        <FormField id="familyHeadName" label="Family head name" required error={errors.familyHeadName} hint="Printed on the card exactly as you type it.">
          <input id="familyHeadName" className="input" value={form.familyHeadName} onChange={set('familyHeadName')} maxLength={120} placeholder="Mr. & Mrs. Tariq Mahmood & Family" />
        </FormField>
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
          Generate card and link
        </button>
      </form>

      <div>
        {created ? (
          <div className="card space-y-4 p-5">
            <h2 className="text-2xl" role="status">Card ready for {created.familyHeadName}</h2>
            <PreviewImage src={created.gifUrl} alt={`Invitation card for ${created.familyHeadName}`} loading="lazy" className="w-full rounded-xl border border-ivory-300 bg-ivory-200" />
            <div>
              <label htmlFor="new-link" className="label">Private family RSVP link</label>
              <div className="flex gap-2">
                <input id="new-link" readOnly value={created.inviteLink} className="input" onFocus={(e) => e.target.select()} />
                <button type="button" className="btn btn-primary" onClick={copyLink}>Copy</button>
              </div>
              <p className="mt-2 text-sm">Share this link with {created.familyHeadName}. It opens the guest page where they can enter their name and add family members.</p>
              <a className="btn btn-outline btn-sm mt-2" href={`${created.inviteLink}#rsvp-heading`} target="_blank" rel="noreferrer">Open guest RSVP form</a>
            </div>
            <CardActions invite={created} />
            <button type="button" className="btn btn-outline btn-sm" onClick={onOpenExcel}>Connect RSVP list to Excel</button>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-gold-400 bg-ivory-50 p-8 text-center text-sm text-stone-600">
            The personalized card and its private link will appear here.
          </div>
        )}
      </div>
    </div>
  );
}
