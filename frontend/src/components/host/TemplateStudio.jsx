import { useEffect, useMemo, useState } from 'react';
import { hostApi } from '../../api/endpoints';
import { getErrorMessage, normalizeError } from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { DEFAULT_COLORS, EVENT_SUGGESTIONS, FONT_STYLES, formatDate, toDateInput } from '../../lib/format';
import CardPreview from './CardPreview';
import FormField from '../ui/FormField';
import Spinner from '../ui/Spinner';
import ConfirmDialog from '../ui/ConfirmDialog';
import EmptyState from '../ui/EmptyState';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/gif', 'image/png', 'image/jpeg', 'image/webp'];

const COLOR_FIELDS = [
  { key: 'primary', label: 'Primary' },
  { key: 'secondary', label: 'Secondary' },
  { key: 'accent', label: 'Accent (titles)' },
  { key: 'text', label: 'Card text' },
  { key: 'background', label: 'Background tint' },
];

const emptyForm = () => ({
  brideName: '',
  groomName: '',
  eventTitle: '',
  eventDate: '',
  venue: '',
  rsvpDeadline: '',
  fontStyle: 'classic',
  themeColors: { ...DEFAULT_COLORS },
});

const fromTemplate = (t) => ({
  brideName: t.brideName,
  groomName: t.groomName,
  eventTitle: t.eventTitle,
  eventDate: toDateInput(t.eventDate),
  venue: t.venue,
  rsvpDeadline: toDateInput(t.rsvpDeadline),
  fontStyle: t.fontStyle || 'classic',
  themeColors: { ...DEFAULT_COLORS, ...(t.themeColors || {}) },
});

/** Create, edit and delete card templates, with a live preview. */
export default function TemplateStudio({ templates, onChanged }) {
  const toast = useToast();
  const [editing, setEditing] = useState(null); // template object being edited, or null for "new"
  const [form, setForm] = useState(emptyForm);
  const [file, setFile] = useState(null);
  const [fileUrl, setFileUrl] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Local preview of the chosen file; released when it changes.
  useEffect(() => {
    if (!file) {
      setFileUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const previewImage = useMemo(() => fileUrl || (editing && editing.baseAssetUrl) || '', [fileUrl, editing]);

  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));
  const setColor = (key) => (event) => setForm((f) => ({ ...f, themeColors: { ...f.themeColors, [key]: event.target.value } }));

  const startNew = () => {
    setEditing(null);
    setForm(emptyForm());
    setFile(null);
    setErrors({});
    setServerError('');
  };

  const startEdit = (template) => {
    setEditing(template);
    setForm(fromTemplate(template));
    setFile(null);
    setErrors({});
    setServerError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const pickFile = (event) => {
    const chosen = event.target.files && event.target.files[0];
    if (!chosen) return;
    if (!ALLOWED_TYPES.includes(chosen.type)) {
      setErrors((e) => ({ ...e, file: 'Choose a GIF, PNG, JPG or WebP image.' }));
      event.target.value = '';
      return;
    }
    if (chosen.size > MAX_BYTES) {
      setErrors((e) => ({ ...e, file: 'That image is larger than 5 MB.' }));
      event.target.value = '';
      return;
    }
    setErrors((e) => ({ ...e, file: undefined }));
    setFile(chosen);
  };

  const validate = () => {
    const next = {};
    if (!form.brideName.trim()) next.brideName = 'Enter the bride\u2019s name.';
    if (!form.groomName.trim()) next.groomName = 'Enter the groom\u2019s name.';
    if (!form.eventTitle.trim()) next.eventTitle = 'Enter the event, e.g. Barat.';
    if (!form.eventDate) next.eventDate = 'Choose the event date.';
    if (!form.venue.trim()) next.venue = 'Enter the venue.';
    if (form.rsvpDeadline && form.eventDate && form.rsvpDeadline > form.eventDate) {
      next.rsvpDeadline = 'The RSVP deadline must be on or before the event date.';
    }
    if (!editing && !file) next.file = 'Upload a background image or GIF.';
    return next;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    setServerError('');
    try {
      const payload = { ...form, rsvpDeadline: form.rsvpDeadline };
      if (editing) {
        const res = await hostApi.updateTemplate(editing._id, payload, file);
        toast.success(
          res.cardsRefreshed > 0 ? `Template saved. ${res.cardsRefreshed} family card(s) updated.` : 'Template saved.'
        );
      } else {
        await hostApi.createTemplate(payload, file);
        toast.success('Template created. You can now create family cards with it.');
      }
      startNew();
      onChanged();
    } catch (err) {
      const normalized = normalizeError(err);
      setErrors((current) => ({ ...current, ...normalized.fieldErrors }));
      setServerError(normalized.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await hostApi.deleteTemplate(toDelete._id);
      toast.success('Template deleted.');
      if (editing && editing._id === toDelete._id) startNew();
      setToDelete(null);
      onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const err = (field) => errors[field];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <form onSubmit={handleSubmit} noValidate className="card space-y-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-2xl">{editing ? 'Edit template' : 'New template'}</h2>
          {editing && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={startNew}>Cancel editing</button>
          )}
        </div>

        {serverError && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{serverError}</div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="brideName" label="Bride" error={err('brideName')}>
            <input id="brideName" className="input" value={form.brideName} onChange={set('brideName')} maxLength={60} />
          </FormField>
          <FormField id="groomName" label="Groom" error={err('groomName')}>
            <input id="groomName" className="input" value={form.groomName} onChange={set('groomName')} maxLength={60} />
          </FormField>
          <FormField id="eventTitle" label="Event" error={err('eventTitle')} hint="Mehndi, Barat, Walima...">
            <input id="eventTitle" list="event-suggestions" className="input" value={form.eventTitle} onChange={set('eventTitle')} maxLength={60} />
            <datalist id="event-suggestions">
              {EVENT_SUGGESTIONS.map((s) => <option key={s} value={s} />)}
            </datalist>
          </FormField>
          <FormField id="eventDate" label="Event date" error={err('eventDate')}>
            <input id="eventDate" type="date" className="input" value={form.eventDate} onChange={set('eventDate')} />
          </FormField>
          <FormField id="venue" label="Venue" error={err('venue')} className="sm:col-span-2">
            <input id="venue" className="input" value={form.venue} onChange={set('venue')} maxLength={160} />
          </FormField>
          <FormField id="rsvpDeadline" label="RSVP deadline (optional)" error={err('rsvpDeadline')} hint="After this day, families can no longer change their RSVP.">
            <input id="rsvpDeadline" type="date" className="input" value={form.rsvpDeadline} onChange={set('rsvpDeadline')} />
          </FormField>
          <FormField id="fontStyle" label="Font style">
            <select id="fontStyle" className="input" value={form.fontStyle} onChange={set('fontStyle')}>
              {FONT_STYLES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </FormField>
        </div>

        <fieldset>
          <legend className="label">Theme colors</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {COLOR_FIELDS.map((c) => (
              <label key={c.key} className="flex flex-col items-start gap-1 text-xs text-stone-600">
                {c.label}
                <input type="color" aria-label={`${c.label} color`} value={form.themeColors[c.key]} onChange={setColor(c.key)} className="h-10 w-full cursor-pointer rounded border border-ivory-300 bg-white p-1" />
              </label>
            ))}
          </div>
        </fieldset>

        <FormField
          id="baseImage"
          label={editing ? 'Replace background (optional)' : 'Background image or GIF'}
          error={err('file')}
          hint="GIF, PNG, JPG or WebP, up to 5 MB. Use at least 1000 px wide, with empty space for the text."
        >
          <input id="baseImage" type="file" accept="image/gif,image/png,image/jpeg,image/webp" onChange={pickFile} className="input file:mr-3 file:rounded file:border-0 file:bg-maroon-700 file:px-3 file:py-1.5 file:text-sm file:text-white" />
        </FormField>

        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy && <Spinner />}
          {editing ? 'Save changes' : 'Create template'}
        </button>
      </form>

      <div className="space-y-4">
        <div className="card p-4 lg:sticky lg:top-4">
          <h3 className="mb-3 text-lg">Live preview</h3>
          <CardPreview values={form} imageUrl={previewImage} label="Live preview of the invitation card" />
          <p className="hint">
            Close approximation. The final card is drawn on your image with the same text and colors, and any GIF
            animation is kept.
          </p>
        </div>
      </div>

      <section className="lg:col-span-2" aria-label="Your templates">
        <h2 className="mb-3 text-2xl">Your templates</h2>
        {templates.length === 0 ? (
          <EmptyState title="No templates yet" text="Create your first template above. Every family card is built from one." />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => (
              <li key={t._id} className="card overflow-hidden">
                <CardPreview values={t} imageUrl={t.baseAssetUrl} label={`Saved template: ${t.eventTitle}, ${t.brideName} and ${t.groomName}`} />
                <div className="p-4">
                  <p className="font-medium text-stone-900">{t.eventTitle} &middot; {t.brideName} &amp; {t.groomName}</p>
                  <p className="text-xs text-stone-600">{formatDate(t.eventDate)}</p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => startEdit(t)}>Edit</button>
                    <button type="button" className="btn btn-ghost btn-sm text-red-700" onClick={() => setToDelete(t)}>Delete</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(toDelete)}
        danger
        busy={deleting}
        title="Delete this template?"
        message="Its background image is removed too. Templates that family invitations still use cannot be deleted."
        confirmLabel="Delete template"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
