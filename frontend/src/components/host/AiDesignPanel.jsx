import { useEffect, useState } from 'react';
import { hostApi, saveBlob } from '../../api/endpoints';
import { cardFrameToPdf } from '../../lib/cardPdf';
import Spinner from '../ui/Spinner';

export default function AiDesignPanel() {
  const [prompt, setPrompt] = useState('');
  const [motion, setMotion] = useState('none');
  const [card, setCard] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => () => {
    if (card) URL.revokeObjectURL(card.url);
  }, [card]);

  async function generate(event) {
    event.preventDefault();
    if (busy || prompt.trim().length < 5) return;
    setBusy('generate');
    setError('');
    try {
      const image = await hostApi.generateCard(prompt.trim());
      if (image.type !== 'image/jpeg' || !image.size) throw new Error();
      setCard({ image, url: URL.createObjectURL(image), prompt: prompt.trim() });
    } catch (err) {
      setError(err.response?.status === 429
        ? 'The generation limit has been reached. Try again later.'
        : 'Could not generate your invitation. Please try again.');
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
        <div className="rounded-lg border border-ivory-300 p-4">
          <label htmlFor="card-motion" className="label">Motion for the GIF</label>
          <select id="card-motion" className="input" value={motion} disabled={Boolean(busy)} onChange={(event) => setMotion(event.target.value)}>
            <option value="none">No motion (still card)</option>
            <option value="sparkle">Twinkling sparkles</option>
            <option value="petals">Falling petals</option>
          </select>
          <p className="hint">Motion appears in the downloaded GIF. JPG and PDF stay still.</p>
        </div>
        <button type="submit" className="btn btn-primary" disabled={Boolean(busy) || prompt.trim().length < 5}>
          {busy === 'generate' ? <><Spinner /> Creating invitation...</> : card ? 'Regenerate invitation' : 'Generate invitation'}
        </button>
        {error && <p role="alert" className="field-error">{error}</p>}
      </form>
      {card && (
        <section className="card space-y-3 p-4" aria-label="Generated invitation">
          <img src={card.url} alt="Generated wedding invitation" className="max-h-[65vh] w-full rounded-lg object-contain" />
          {card.prompt !== prompt.trim() && <p className="hint">This is the previous invitation. Regenerate to apply your edits.</p>}
          <div className="flex flex-wrap gap-2">
            {['jpg', 'pdf', 'gif'].map((format) => (
              <button type="button" key={format} className="btn btn-outline btn-sm" disabled={Boolean(busy)} onClick={() => download(format)}>
                {busy === format && <Spinner />} Download {format.toUpperCase()}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
