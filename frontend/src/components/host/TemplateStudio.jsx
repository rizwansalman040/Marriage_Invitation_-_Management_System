import PreviewImage from '../ui/PreviewImage';
import { useEffect, useMemo, useState } from 'react';
import { cardFrameToPdf } from '../../lib/cardPdf';
import { hostApi, saveBlob } from '../../api/endpoints';
import { getErrorMessage, normalizeError } from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { reportFormErrors } from '../../lib/formErrors';
import { DEFAULT_COLORS, EVENT_SUGGESTIONS, FONT_STYLES, formatDate, toDateInput } from '../../lib/format';
import CardPreview from './CardPreview';
import AiDesignPanel from './AiDesignPanel';
import SharedMedia from './SharedMedia';
import TemplateGifDownload from './TemplateGifDownload';
import FormField from '../ui/FormField';
import Spinner from '../ui/Spinner';
import ConfirmDialog from '../ui/ConfirmDialog';
import EmptyState from '../ui/EmptyState';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const CARD_SIZES = [
  { label: '5 × 7 portrait', width: 1000, height: 1400 },
  { label: 'Story', width: 1080, height: 1920 },
  { label: 'Square', width: 1080, height: 1080 },
  { label: 'A5', width: 1748, height: 2480 },
];

function makeBlankBackground(width, height, color) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.fillStyle = color;
  context.fillRect(0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(new File([blob], 'blank-card.png', { type: 'image/png' }));
      else reject(new Error('Could not create the background image.'));
    });
  });
}

const ANIMATIONS = [
  { value: 'none', label: 'No motion (still card)' },
  { value: 'sparkle', label: 'Twinkling sparkles' },
  { value: 'petals', label: 'Falling petals' },
];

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
  eventTime: '',
  mapUrl: '',
  message: '',
  animation: 'none',
  cardWidth: 1000,
  cardHeight: 1400,
  layers: null,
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
  eventTime: t.eventTime || '',
  mapUrl: t.mapUrl || '',
  message: t.message || '',
  animation: t.animation || 'none',
  cardWidth: t.cardWidth ?? '',
  cardHeight: t.cardHeight ?? '',
  layers: t.layers ?? null,
  venue: t.venue,
  rsvpDeadline: toDateInput(t.rsvpDeadline),
  fontStyle: t.fontStyle || 'classic',
  themeColors: { ...DEFAULT_COLORS, ...(t.themeColors || {}) },
});

/** Create, edit and delete card templates, with a live preview. */
export default function TemplateStudio({ templates, onChanged, templateApi = hostApi, ai = false }) {
  const toast = useToast();
  const [editing, setEditing] = useState(null); // template object being edited, or null for "new"
  const newForm = () => ({ ...emptyForm(), eventTitle: ai ? 'Wedding' : '' });
  const [form, setForm] = useState(newForm);
  const [guestName, setGuestName] = useState('');
  const [generating, setGenerating] = useState(false);
  const [file, setFile] = useState(null);
  const [fileUrl, setFileUrl] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [customSize, setCustomSize] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0); // resets the file input
  const [libraryBackground, setLibraryBackground] = useState(null);
  const [mediaRefresh, setMediaRefresh] = useState(0);
  const [savedTemplate, setSavedTemplate] = useState(null);
  const [aiVersion, setAiVersion] = useState(0);


  const [source, setSource] = useState(null);
  const [page, setPage] = useState(1);
  const [gallery, setGallery] = useState({ templates: [] });
  useEffect(() => {
    let active = true;
    if (ai) return undefined;
    templateApi.listShared(page).then((data) => {
      if (active) setGallery(data);
    }).catch((error) => { if (active) toast.error(getErrorMessage(error)); });
    return () => { active = false; };
  }, [ai, templateApi, page, toast, mediaRefresh]);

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

  const previewImage = useMemo(() => libraryBackground?.url || fileUrl || source?.baseAssetUrl || editing?.baseAssetUrl || '', [fileUrl, libraryBackground, source, editing]);

  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));
  const setColor = (key) => (event) => setForm((f) => ({ ...f, themeColors: { ...f.themeColors, [key]: event.target.value } }));

  const startNew = () => {
    setEditorVersion((value) => value + 1);
    setEditing(null);
    setSource(null);
    setCustomSize(false);
    setForm(newForm());
    setGuestName('');
    setFile(null);
    setLibraryBackground(null);
    setErrors({});
    setServerError('');
  };

  const startEdit = (template, copy = false) => {
    setEditorVersion((value) => value + 1);
    setSource(copy ? template : null);
    setEditing(copy ? null : template);
    setAiVersion((value) => value + 1);
    setCustomSize(false);
    setForm(fromTemplate(template));
    setGuestName('');
    setFile(null);
    setLibraryBackground(null);
    setErrors({});
    setServerError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const pickFile = (event) => {
    const chosen = event.target.files && event.target.files[0];
    if (!chosen) return;
    if (!ALLOWED_TYPES.includes(chosen.type)) {
      setErrors((e) => ({ ...e, file: 'Choose a PNG, JPG or WebP background image.' }));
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
    setLibraryBackground(null);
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
    if (customSize || form.cardWidth || form.cardHeight || (!editing && !file && !libraryBackground)) {
      if (!Number.isInteger(Number(form.cardWidth)) || form.cardWidth < 500 || form.cardWidth > 2500) {
        next.cardWidth = 'Enter a width from 500 to 2500 pixels.';
      }
      if (!Number.isInteger(Number(form.cardHeight)) || form.cardHeight < 600 || form.cardHeight > 2500) {
        next.cardHeight = 'Enter a height from 600 to 2500 pixels.';
      }
    }
    return next;
  };

  const checkDetails = (element) => {
    const next = validate();
    setErrors(next);
    setServerError('');
    return !reportFormErrors(element, next, toast.error);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const format = event.nativeEvent.submitter?.value;
    if (!['jpg', 'pdf', 'gif', 'share'].includes(format)) return;
    if (busy || generating || (ai && !file) || !checkDetails(formElement)) return;

    setBusy(true);
    setSavedTemplate(null);
    try {
      const payload = {
        ...form, cardWidth: form.cardWidth || undefined, cardHeight: form.cardHeight || undefined,
        backgroundAssetId: libraryBackground?._id,
      };

      if (!file && !libraryBackground) payload.sourceTemplateId = source?._id || editing?._id;
      const background = file || (libraryBackground || editing || source ? null
        : await makeBlankBackground(form.cardWidth, form.cardHeight, form.themeColors.primary));
      if (format !== 'share') {
        if (ai && guestName.trim()) payload.guestName = guestName.trim();
        const image = await templateApi.downloadDraft(payload, background, format === 'gif' ? 'gif' : 'jpeg');
        saveBlob(format === 'pdf' ? await cardFrameToPdf(image) : image, 'invitation.' + format);
        return;
      }
      payload.shared = true;
      let result;
      if (editing) {
        result = await templateApi.updateTemplate(editing._id, payload, file);
        toast.success('Template saved.');
      } else {
        result = await templateApi.createTemplate(payload, background);
        toast.success('Template created.');
      }
      startNew();
      setAiVersion((value) => value + 1); // a fresh AI panel for the next template
      setSavedTemplate(result.template);
      setMediaRefresh((value) => value + 1);
      onChanged();
    } catch (err) {
      const normalized = normalizeError(err);
      setErrors((current) => ({ ...current, ...normalized.fieldErrors }));
      setServerError(normalized.message);
      reportFormErrors(formElement, normalized.fieldErrors, toast.error);
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await templateApi.deleteTemplate(toDelete._id);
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
  const selectedSize = CARD_SIZES.findIndex(({ width, height }) => width === Number(form.cardWidth) && height === Number(form.cardHeight));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <form onSubmit={handleSubmit} noValidate className="card space-y-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-2xl">{editing ? 'Edit template' : ai ? 'AI Template Studio' : 'Template Studio'}</h2>
          {editing && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={startNew}>Cancel editing</button>
          )}
        </div>


        {serverError && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{serverError}</div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="brideName" label="Bride name" required error={err('brideName')}>
            <input id="brideName" className="input" value={form.brideName} onChange={set('brideName')} maxLength={60} />
          </FormField>
          <FormField id="groomName" label="Groom name" required error={err('groomName')}>
            <input id="groomName" className="input" value={form.groomName} onChange={set('groomName')} maxLength={60} />
          </FormField>
          <FormField id="eventTitle" label="Event" required error={err('eventTitle')} hint="Mehndi, Barat, Walima...">
            <input id="eventTitle" list="event-suggestions" className="input" value={form.eventTitle} onChange={set('eventTitle')} maxLength={60} />
            <datalist id="event-suggestions">
              {EVENT_SUGGESTIONS.map((s) => <option key={s} value={s} />)}
            </datalist>
          </FormField>
          <FormField id="eventDate" label={ai ? "Wedding date" : "Event date"} required error={err('eventDate')}>
            <input id="eventDate" type="date" className="input" value={form.eventDate} onChange={set('eventDate')} />
          </FormField>
          <FormField id="eventTime" label="Event time (optional)" error={err('eventTime')}>
            <input id="eventTime" type="time" className="input" value={form.eventTime} onChange={set('eventTime')} />
          </FormField>
          <FormField id="venue" label="Venue" required error={err('venue')} className="sm:col-span-2">
            <input id="venue" className="input" value={form.venue} onChange={set('venue')} maxLength={160} />
          </FormField>
          {ai && (
            <FormField id="guestName" label="Guest or family name" hint="Optional. Change this name for each download without generating again." className="sm:col-span-2">
              <input id="guestName" className="input" placeholder="Mr. Sheru and family" maxLength={100} value={guestName} onChange={(event) => setGuestName(event.target.value)} />
            </FormField>
          )}
          <FormField id="message" label="Message on the card (optional)" error={err('message')} hint="For example: Dinner and dancing to follow." className="sm:col-span-2">
            <input id="message" className="input" value={form.message} onChange={set('message')} maxLength={160} />
          </FormField>
        </div>

        {ai && (
          <AiDesignPanel key={aiVersion} api={templateApi} eventTitle={form.eventTitle} cardWidth={form.cardWidth} cardHeight={form.cardHeight}
            disabled={busy} busy={generating} setBusy={setGenerating} checkDetails={checkDetails} onUse={setFile} />
        )}

        {!ai && <>
        <details className="rounded-lg border border-ivory-300 p-3">
          <summary className="cursor-pointer text-sm font-medium">More card options (size, fonts, colours, map link, RSVP deadline)</summary>
          <div className="mt-3 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="mapUrl" label="Map link (optional)" error={err('mapUrl')} className="sm:col-span-2">
            <input id="mapUrl" type="url" className="input" value={form.mapUrl} onChange={set('mapUrl')} maxLength={500} />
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
        <FormField id="cardSize" label="Card size">
          <select id="cardSize" className="input" value={customSize || selectedSize < 0 ? 'custom' : selectedSize} onChange={(event) => {
            const size = CARD_SIZES[event.target.value];
            setCustomSize(!size);
            if (!size) return;
            setForm((value) => ({ ...value, cardWidth: size.width, cardHeight: size.height }));
          }}>
            {CARD_SIZES.map(({ label }, index) => <option key={label} value={index}>{label}</option>)}
            <option value="custom">Custom</option>
          </select>
        </FormField>
        {(customSize || selectedSize < 0) && <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="cardWidth" label="Width (pixels)" error={err('cardWidth')}>
            <input id="cardWidth" type="number" min={500} max={2500} className="input" value={form.cardWidth} onChange={set('cardWidth')} />
          </FormField>
          <FormField id="cardHeight" label="Height (pixels)" error={err('cardHeight')}>
            <input id="cardHeight" type="number" min={600} max={2500} className="input" value={form.cardHeight} onChange={set('cardHeight')} />
          </FormField>
        </div>}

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
          </div>
        </details>

        <FormField
          id="baseImage"
          label="Background image (optional)"
          error={err('file')}
          hint="PNG, JPG or WebP up to 5 MB. Save the template to add the image to the library."
        >
          <input id="baseImage" key={libraryBackground?._id || editorVersion} type="file" accept="image/png,image/jpeg,image/webp" onChange={pickFile} className="input file:mr-3 file:rounded file:border-0 file:bg-maroon-700 file:px-3 file:py-1.5 file:text-sm file:text-white" />
        </FormField>
        <section aria-label="Uploaded backgrounds" className="space-y-2">
          <h3 className="text-lg">Uploaded backgrounds</h3>
          {fileUrl && <PreviewImage src={fileUrl} alt="New background preview" className="h-24 w-full rounded border object-contain" />}
          <SharedMedia api={templateApi} expanded kind="image" refresh={mediaRefresh} selectLabel="Use as background"
            selectedId={libraryBackground?._id} disabled={busy} onSelect={(asset) => {
              setFile(null);
              setLibraryBackground(asset);
            }} />
        </section>

        </>}

        {(!ai || file) && <fieldset disabled={generating || busy} className="space-y-4">
        <section aria-label="Card output" className="space-y-2 rounded-lg border border-ivory-300 p-4">
          <h3 className="text-lg">Card output</h3>
          <FormField id="animation" label="Motion for the GIF" error={err('animation')}
            hint="With motion the GIF is a real animation. Without it the GIF is a single still frame. JPG and PDF stay still.">
            <select id="animation" className="input" value={form.animation} onChange={set('animation')}>
              {ANIMATIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </FormField>
        </section>

        <div className="flex flex-wrap gap-2">

          <button type="submit" value="jpg" className="btn btn-outline" disabled={busy}>Download JPG</button>
          <button type="submit" value="pdf" className="btn btn-outline" disabled={busy}>Download PDF</button>
          <button type="submit" value="gif" className="btn btn-outline" disabled={busy}>Download GIF</button>
          <p className="w-full text-sm text-stone-600">Downloads stay private. {ai && 'The guest name is excluded from shared templates. '}Uploading shares the design and event details with all hosts. Anyone with the background URL can view the image.</p>
          <button type="submit" value="share" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner />}
            {editing?.shared ? 'Update shared template' : 'Upload as shared template'}
          </button>
        </div>
        </fieldset>}
        {savedTemplate && (
          <div className="flex flex-wrap items-center gap-2 rounded border border-ivory-300 p-3">
            <p role="status" className="text-sm">{savedTemplate.eventTitle} template saved.</p>
            <TemplateGifDownload api={templateApi} templateId={savedTemplate._id} />

          </div>
        )}
      </form>

      <div className="space-y-4">
        <div className="card p-4 lg:sticky lg:top-4">
          <h3 className="mb-3 text-lg">Live preview</h3>
          {ai && <p className="mb-3 text-sm text-stone-600">{file ? "Edit any name or detail to update this card. Find shared designs in Template Studio." : "Generate your invitation to add the scenery."}</p>}
          {libraryBackground && <p className="my-2 text-sm">Background selected from the shared library</p>}
          <CardPreview values={form} familyName={guestName.trim()} imageUrl={previewImage} label="Live preview of the invitation card" />
          {form.animation !== 'none' && <p className="mt-2 text-xs text-stone-600">Motion ({ANIMATIONS.find((item) => item.value === form.animation)?.label.toLowerCase()}) is added when the GIF is created, so it is not shown in this still preview.</p>}
          {Array.isArray(form.layers) && (
            <div className="mt-3 space-y-2 text-sm">
              <p>This template uses an older custom layout.</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setForm((value) => ({ ...value, layers: null }))}>
                Switch to the standard layout
              </button>
            </div>
          )}
        </div>
      </div>

      {!ai && <>
      <section className="lg:col-span-2" aria-label="Your templates">
        <h2 className="mb-3 text-2xl">Your templates</h2>
        {templates.length === 0 ? (
          <EmptyState title="No templates yet" text="Create your first template above." />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => (
              <li key={t._id} className="card overflow-hidden">
                <CardPreview values={t} imageUrl={t.baseAssetUrl} label={`Saved template: ${t.eventTitle}, ${t.brideName} and ${t.groomName}`} />
                <div className="p-4">
                  <p className="font-medium text-stone-900">{t.eventTitle} &middot; {t.brideName} &amp; {t.groomName}</p>
                  <p className="text-xs text-stone-600">{formatDate(t.eventDate)}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => startEdit(t)}>Edit</button>

                    <TemplateGifDownload api={templateApi} templateId={t._id} />
                    <button type="button" className="btn btn-ghost btn-sm text-red-700" onClick={() => setToDelete(t)}>Delete</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>


      <section className="lg:col-span-2 space-y-3">
        <h2 className="text-2xl">Templates from other hosts</h2>
        {!gallery.templates.length && <p className="text-sm">No shared designs on this page.</p>}
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {gallery.templates.map((item) => (
            <li key={item._id} className="card space-y-3 p-3">
              <CardPreview values={item} imageUrl={item.baseAssetUrl} />
              <button type="button" className="btn btn-outline" onClick={() => startEdit(item, true)}>Use a copy</button>
            </li>
          ))}
        </ul>
        {page > 1 && <button className="btn btn-outline" onClick={() => setPage(page - 1)}>Previous</button>}
        {gallery.more && <button className="btn btn-outline" onClick={() => setPage(page + 1)}>Next</button>}
      </section>

      </>}
      <ConfirmDialog
        open={Boolean(toDelete)}
        danger
        busy={deleting}
        title="Delete this template?"
        message="This removes your saved template. Shared artwork stays in the library. Templates in use by a family invitation must be reassigned first."
        confirmLabel="Delete template"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
