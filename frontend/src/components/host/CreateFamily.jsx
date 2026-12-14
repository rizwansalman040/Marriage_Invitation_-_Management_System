import { useState } from 'react';
import { hostApi } from '../../api/endpoints';
import { normalizeError } from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { copyText, formatDate } from '../../lib/format';
import CardPreview from './CardPreview';
import PreviewImage from '../ui/PreviewImage';
import SharedMedia from './SharedMedia';
import { reportFormErrors } from '../../lib/formErrors';
import InvitedGuestsFields, { emptyInvited, invitedToPayload, validateInvited } from './InvitedGuestsFields';
import FormField from '../ui/FormField';
import Spinner from '../ui/Spinner';

export default function CreateFamily({ templates = [], onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ familyHeadName: '', phone: '' });
  const [invited, setInvited] = useState(emptyInvited);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);
  const [templateId, setTemplateId] = useState('');
  const [aiCard, setAiCard] = useState(null);
  const selected = templates.find((item) => item._id === templateId);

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
      const res = await hostApi.createInvite({
        familyHeadName: name, phone: form.phone.trim(), ...invitedToPayload(invited),
        templateId: selected?._id, aiTemplateId: aiCard?._id,
      });
      setCreated(res.invite);
      setForm((f) => ({ ...f, familyHeadName: '', phone: '' }));
      setInvited(emptyInvited());
      setTemplateId('');
      setAiCard(null);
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
        <fieldset disabled={busy} className="space-y-3 rounded-lg border border-ivory-300 p-3">
          <legend className="label">Invitation card (optional)</legend>
          <FormField id="templateId" label="Saved template" error={errors.templateId}
            hint="The selected card appears above the RSVP form. Leave this empty for a link only.">
            <select id="templateId" className="input" value={aiCard ? 'ai' : templateId}
              onChange={(event) => { setTemplateId(event.target.value); setAiCard(null); }}>
              <option value="">No card</option>
              {aiCard && <option value="ai">Selected AI invitation</option>}
              {templates.map((item) => (
                <option key={item._id} value={item._id}>{item.eventTitle} — {item.brideName} &amp; {item.groomName} · {formatDate(item.eventDate)}</option>
              ))}
            </select>
          </FormField>
          <SharedMedia api={hostApi} kind="ai-template" browseLabel="Choose a shared AI invitation" selectLabel="Use this card"
            selectedId={aiCard?._id} onSelect={(item) => { setAiCard(item); setTemplateId(''); }} />
          {aiCard && <p className="hint">This card is sent as shown. Check any guest names already printed on it.</p>}
          {(selected || aiCard) && (
            <div className="mx-auto max-w-xs">
              {aiCard ? <PreviewImage src={aiCard.url} className="w-full rounded-lg" alt="Selected AI invitation" />
                : <CardPreview values={selected} imageUrl={selected.baseAssetUrl} familyName={form.familyHeadName.trim()} />}
            </div>
          )}
        </fieldset>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy && <Spinner />}
          Create family link
        </button>
      </form>

      <div>
        {created ? (
          <div className="card space-y-4 p-5">
            <h2 className="text-2xl" role="status">Family link ready for {created.familyHeadName}</h2>
            {created.gifUrl && <PreviewImage src={created.gifUrl} alt="Card shown on the family page" className="mx-auto max-h-80 rounded-lg object-contain" />}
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
              <a className="btn btn-outline btn-sm mt-2" href={created.inviteLink} target="_blank" rel="noreferrer">Open the family’s page</a>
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
