import { useEffect, useMemo, useState } from 'react';
import { getErrorMessage } from '../../api/axios';
import { saveBlob } from '../../api/endpoints';
import { cardFrameToPdf } from '../../lib/cardPdf';
import Spinner from '../ui/Spinner';

const MAX_REFERENCE_BYTES = 5 * 1024 * 1024;
const REFERENCE_TYPES = ['image/jpeg', 'image/gif'];

function dataUrlToFile(dataUrl) {
  const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]), (char) => char.charCodeAt(0));
  return new File([bytes], 'ai-background.jpg', { type: 'image/jpeg' });
}

/**
 * Describe the design in words, optionally add a JPG/GIF reference, pick one of the two models, then
 * generate. The preview becomes the current background without publishing it.
 */
export default function AiDesignPanel({ api, eventTitle, cardWidth, cardHeight, disabled, onUse }) {
  const [models, setModels] = useState(null);
  const [modelsError, setModelsError] = useState('');
  const [modelId, setModelId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [reference, setReference] = useState(null);
  const [referenceUrl, setReferenceUrl] = useState('');
  const [referenceError, setReferenceError] = useState('');
  const [textOnly, setTextOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  useEffect(() => {
    let active = true;
    api.aiModels().then((res) => {
      if (!active) return;
      setModels(res.models.map((item, index) => ({ ...item, label: 'Model ' + (index + 1) })));
      setModelId((current) => current || res.models.find((model) => model.available)?.id || '');
    }).catch((err) => active && setModelsError(getErrorMessage(err)));
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    if (!reference) { setReferenceUrl(''); return undefined; }
    const url = URL.createObjectURL(reference);
    setReferenceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [reference]);

  const model = useMemo(() => (models || []).find((item) => item.id === modelId), [models, modelId]);
  const conflict = Boolean(reference && model && !model.supportsReference);
  const blocked = conflict && !textOnly;

  const pickReference = (event) => {
    const chosen = event.target.files?.[0];
    if (!chosen) return;
    setTextOnly(false);
    if (!REFERENCE_TYPES.includes(chosen.type)) { setReferenceError('Choose a JPG or GIF image.'); setFileInputKey((k) => k + 1); return; }
    if (chosen.size > MAX_REFERENCE_BYTES) { setReferenceError('That image is larger than 5 MB.'); setFileInputKey((k) => k + 1); return; }
    setReferenceError('');
    setReference(chosen);
  };
  const removeReference = () => { setReference(null); setReferenceError(''); setTextOnly(false); setFileInputKey((k) => k + 1); };

  const generate = async () => {
    if (prompt.trim().length < 5) { setError('Describe the colours, style or layout you want (at least a few words).'); return; }
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('model', modelId);
      form.append('designPrompt', prompt.trim());
      if (eventTitle) form.append('eventTitle', eventTitle);
      if (cardWidth) form.append('cardWidth', cardWidth);
      if (cardHeight) form.append('cardHeight', cardHeight);
      if (reference && !conflict) form.append('referenceImage', reference);
      else if (reference && conflict && textOnly) form.append('textOnly', 'true');
      const design = await api.generateBackground(form);
      setResult({ ...design, model });
      onUse(dataUrlToFile(design.image));
    } catch (err) {
      setError(getErrorMessage(err)
        .replace(/CF_AI_API_TOKEN|GEMINI_API_KEY/g, 'the API key')
        .replace(/Cloudflare(?: Workers AI)?|Google AI Studio|Gemini|Model 4/gi, model.label));
    } finally {
      setBusy(false);
    }
  };

  const download = async (format) => {
    try {
      const jpeg = dataUrlToFile(result.image);
      saveBlob(format === 'pdf' ? await cardFrameToPdf(jpeg) : jpeg, 'design.' + format);
    } catch { setError('Could not download the design. Please retry.'); }
  };

  const use = () => { onUse(dataUrlToFile(result.image)); };

  return (
    <section aria-label="Design with AI" className="space-y-4 rounded-lg border border-ivory-300 p-4">
      <div>
        <h3 className="text-lg">Describe the design</h3>
        <p className="text-sm text-stone-600">The AI paints the background only. The names, date, venue and message stay exact because the app writes them on top.</p>
      </div>

      <label className="block text-sm">
        Colours, style and layout
        <textarea className="input mt-1 min-h-24" value={prompt} maxLength={1000} disabled={busy} onChange={(event) => setPrompt(event.target.value)}
          placeholder="e.g. Deep maroon and gold, Mughal floral border, soft glowing lanterns at the top, calm space in the middle" />
        <span className="text-xs text-stone-500">{prompt.length}/1000</span>
      </label>

      <div className="space-y-2">
        <p className="text-sm">Reference image (optional, JPG or GIF)</p>
        <input key={fileInputKey} type="file" accept="image/jpeg,image/gif" onChange={pickReference} disabled={busy}
          className="input file:mr-3 file:rounded file:border-0 file:bg-maroon-700 file:px-3 file:py-1.5 file:text-sm file:text-white" aria-label="Reference image" />
        {referenceError && <p role="alert" className="field-error">{referenceError}</p>}
        {referenceUrl && (
          <div className="flex items-center gap-3">
            <img src={referenceUrl} alt="Reference preview" className="h-24 w-24 rounded border object-cover" />
            <div className="space-x-2">
              <button type="button" className="btn btn-outline btn-sm" onClick={removeReference} disabled={busy}>Remove</button>
              <span className="text-xs text-stone-500">To replace it, choose another file above.</span>
            </div>
          </div>
        )}
      </div>

      <fieldset className="space-y-2" disabled={busy}>
        <legend className="text-sm">Choose a model</legend>
        {modelsError && <p role="alert" className="field-error">{modelsError}</p>}
        {!models && !modelsError && <p className="text-sm text-stone-600">Loading models…</p>}
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Model">
          {(models || []).map((item) => (
            <label key={item.id} className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${item.available ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'} ${modelId === item.id ? 'border-maroon-700 bg-maroon-50' : 'border-ivory-300 bg-white'}`}>
              <input type="radio" name="ai-model" className="mt-1 accent-maroon-700" checked={modelId === item.id} disabled={!item.available} onChange={() => { setModelId(item.id); setTextOnly(false); }} />
              <span>
                <span className="block font-medium">{item.label}</span>
                <span className="block text-xs text-stone-600">
                  {item.available ? (item.supportsReference ? 'Available · takes a reference image' : 'Available · text description only') : (item.note || 'Not available')}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {conflict && (
        <div role="alert" className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p>{model.label} cannot use a reference image. Choose a model marked “takes a reference image”, remove the image, or continue with the text description only.</p>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="accent-maroon-700" checked={textOnly} onChange={(event) => setTextOnly(event.target.checked)} />
            Continue with text only (the reference image will not be sent)
          </label>
        </div>
      )}

      {error && <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error} {models?.some((item) => item.available && item.id !== modelId) && 'You can try another model above.'}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-outline" onClick={generate} disabled={busy || disabled || !modelId || blocked}>
          {busy && <Spinner />}
          {result ? 'Regenerate' : 'Generate design'}
        </button>
        {result && (
          <button type="button" className="btn btn-primary" onClick={use} disabled={busy || disabled}>Apply again</button>
        )}
      </div>
      {busy && <p role="status" className="text-sm text-stone-600">Creating your design with {model?.label}. This can take up to a minute.</p>}
      {result && !busy && (
        <div className="space-y-1">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => download('jpg')}>Design JPG</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => download('pdf')}>Design PDF</button>
          <img src={result.image} alt="AI generated card background" className="max-h-96 w-full rounded border object-contain" />
          <p className="text-xs text-stone-600">Made with {result.model.label}. {result.usedReference ? 'Your reference image was used.' : 'No reference image was used.'}</p>
          <p role="status" className="text-sm text-stone-700">Add event details below to download or share the card.</p>
        </div>
      )}
    </section>
  );
}
