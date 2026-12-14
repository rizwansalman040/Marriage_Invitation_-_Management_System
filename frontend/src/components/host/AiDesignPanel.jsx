import { useEffect, useState } from 'react';
import { hostApi, saveBlob } from '../../api/endpoints';
import { cardFrameToPdf } from '../../lib/cardPdf';
import Spinner from '../ui/Spinner';
import { getErrorMessage } from '../../api/axios';

export default function AiDesignPanel({ template }) {
  const [prompt, setPrompt] = useState('');
  const [motion, setMotion] = useState(template?.aiMotion || 'none');
  const [card, setCard] = useState(null);
  const [busy, setBusy] = useState(template ? 'load' : '');
  const [error, setError] = useState('');
  const [shared, setShared] = useState(Boolean(template));
  const [models, setModels] = useState(null);
  const [modelId, setModelId] = useState('');
  const [retry, setRetry] = useState(0);
  const selected = models?.find((item) => item.id === modelId && item.available);

  useEffect(() => {
    let active = true;
    hostApi.aiModels().then(({ models: options }) => {
      if (active) setModels(options.map(({ id, available }, index) => ({
        id, available, label: 'Model ' + (index + 1),
      })));
    }).catch(() => { if (active) setModels([]); });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (!template) return undefined;
    let active = true;
    hostApi.downloadAiTemplate(template._id).then((image) => {
      if (!active) return;
      if (image.type !== 'image/jpeg' || !image.size) throw new Error();
      setCard({ image, url: URL.createObjectURL(image), prompt: '' });
    }).catch(() => {
      if (active) setError('This shared invitation could not be opened. Try opening it again from Template Studio.');
    }).finally(() => { if (active) setBusy(''); });
    return () => { active = false; };
  }, [template]);

  useEffect(() => () => {
    if (card) URL.revokeObjectURL(card.url);
  }, [card]);

  async function generate(event) {
    event.preventDefault();
    if (busy || !selected || prompt.trim().length < 5) return;
    setBusy('generate');
    setError('');
    try {
      const image = await hostApi.generateCard(prompt.trim(), selected.id);
      if (image.type !== 'image/jpeg' || !image.size) throw new Error();
      setCard({ image, url: URL.createObjectURL(image), prompt: prompt.trim(), model: selected.label });
      setShared(false);
    } catch (err) {
      setError(err.response?.status === 429
        ? 'The generation limit has been reached. Try again later.'
        : 'Could not generate your invitation. Please try again.');
    } finally {
      setBusy('');
    }
  }

  async function share() {
    if (busy || shared || !card) return;
    setBusy('share');
    setError('');
    try {
      await hostApi.shareAiTemplate(card.image, motion);
      setShared(true);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function download(format) {
    setBusy(format);
    setError('');
    try {
      let file = card.image;
      if (format === 'pdf') file = await cardFrameToPdf(file);
      if (format === 'gif') {
        file = await hostApi.animateCard(file, motion);
        if (file.type !== 'image/gif' || !file.size) throw new Error();
      }
      saveBlob(file, 'invitation.' + format);
    } catch {
      setError('Could not download the card. Please try again.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <form className="card space-y-5 p-5" onSubmit={generate}>
        <h2 className="text-2xl">AI Template Studio</h2>
        <div>
          <label htmlFor="card-prompt" className="label">Invitation wording and scenery</label>
          <textarea id="card-prompt" className="input min-h-56" required maxLength={1000}
            value={prompt} disabled={Boolean(busy)} onChange={(event) => setPrompt(event.target.value)}
            placeholder={'Paste the full invitation here. For example:\n\nAyesha & Ali invite Mr. Sheru and family to their wedding.\n15 January 2027 at 7 PM\nRose Garden, Karachi\n\nDesign: Ivory roses, gold lettering and lanterns at sunset.'} />
          <div className="flex justify-between gap-3 text-xs text-stone-600">
            <span>The full text goes to the AI provider. Check spelling and dates before sharing.</span>
            <span>{prompt.length}/1000</span>
          </div>
        </div>
        <fieldset disabled={Boolean(busy)} className="space-y-2">
          <legend className="label">Choose a model</legend>
          {!models && <p role="status">Loading models...</p>}
          <div className="grid grid-cols-2 gap-2">
            {models?.map((item) => (
              <label key={item.id} className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${!item.available ? 'opacity-60' : modelId === item.id ? 'border-maroon-700 bg-maroon-50' : 'cursor-pointer border-ivory-300'}`}>
                <input type="radio" name="model" value={item.id} checked={modelId === item.id}
                  disabled={!item.available} onChange={() => setModelId(item.id)} className="accent-maroon-700" />
                <span>{item.label}{!item.available && <small className="block">Unavailable</small>}</span>
              </label>
            ))}
          </div>
          {models && !models.some((item) => item.available) && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => { setModels(null); setRetry(retry + 1); }}>
              No models available. Retry
            </button>
          )}
        </fieldset>
        <div className="rounded-lg border border-ivory-300 p-4">
          <label htmlFor="card-motion" className="label">Motion for the GIF</label>
          <select id="card-motion" className="input" value={motion} disabled={Boolean(busy)} onChange={(event) => setMotion(event.target.value)}>
            <option value="none">No motion (still card)</option>
            <option value="sparkle">Twinkling sparkles</option>
            <option value="petals">Falling petals</option>
          </select>
          <p className="hint">Motion appears in the downloaded GIF. JPG and PDF stay still.</p>
        </div>
        <button type="submit" className="btn btn-primary" disabled={Boolean(busy) || !selected || prompt.trim().length < 5}>
          {busy === 'generate' ? <><Spinner /> Creating invitation...</> : card ? 'Regenerate invitation' : 'Generate invitation'}
        </button>
        {error && <p role="alert" className="field-error">{error}</p>}
      </form>
      {busy === 'load' && <p role="status">Opening shared invitation...</p>}
      {card && (
        <section className="card space-y-3 p-4" aria-label="Generated invitation">
          <img src={card.url} alt="Generated wedding invitation" className="max-h-[65vh] w-full rounded-lg object-contain" />
          {card.model && <p className="hint">Generated with {card.model}</p>}
          {card.prompt !== prompt.trim() && <p className="hint">This is the previous invitation. Regenerate to apply your edits.</p>}
          <div className="flex flex-wrap gap-2">
            {['jpg', 'pdf', 'gif'].map((format) => (
              <button type="button" key={format} className="btn btn-outline btn-sm" disabled={Boolean(busy)} onClick={() => download(format)}>
                {busy === format && <Spinner />} Download {format.toUpperCase()}
              </button>
            ))}
            {!shared && (
              <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)} onClick={share}>
                {busy === 'share' ? <><Spinner /> Uploading...</> : 'Upload as Template'}
              </button>
            )}
          </div>
          {shared ? (
            <p role="status" className="text-sm text-emerald-800">Shared in Template Studio under Shared AI templates.</p>
          ) : (
            <p className="hint">Uploading shares this image with all hosts, including any names or addresses printed on it. Anyone with the image URL can view it. Your prompt stays private.</p>
          )}
        </section>
      )}
    </div>
  );
}
