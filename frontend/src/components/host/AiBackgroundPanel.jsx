import { useState } from 'react';
import { getErrorMessage } from '../../api/axios';
import Spinner from '../ui/Spinner';

const STYLES = [
  { value: 'royal', label: 'Royal maroon & gold' },
  { value: 'floral', label: 'Ivory & gold florals' },
  { value: 'emerald', label: 'Emerald & gold' },
  { value: 'pastel', label: 'Soft pastel florals' },
  { value: 'minimal', label: 'Modern minimal' },
  { value: 'night', label: 'Midnight & gold lights' },
];

function dataUrlToFile(dataUrl) {
  const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]), (char) => char.charCodeAt(0));
  return new File([bytes], 'ai-background.jpg', { type: 'image/jpeg' });
}

/**
 * Free AI background maker. The host picks a style, clicks Generate, and can
 * regenerate until happy. Nothing is stored until "Use this design" and the
 * template is saved. Names, date and venue are added by the card renderer.
 */
export default function AiBackgroundPanel({ api, eventTitle, cardWidth, cardHeight, disabled, onUse }) {
  const [style, setStyle] = useState('royal');
  const [notes, setNotes] = useState('');
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [used, setUsed] = useState(false);

  const generate = async () => {
    setBusy(true);
    setError('');
    setUsed(false);
    try {
      const result = await api.generateBackground({
        style, notes: notes.trim() || undefined, eventTitle: eventTitle || undefined,
        cardWidth: Number(cardWidth) || undefined, cardHeight: Number(cardHeight) || undefined,
      });
      setImage(result.image);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const use = () => {
    onUse(dataUrlToFile(image));
    setUsed(true);
  };

  return (
    <section aria-label="AI design" className="space-y-3 rounded-lg border border-ivory-300 p-4">
      <div>
        <h3 className="text-lg">Create a design with AI</h3>
        <p className="text-sm text-stone-600">Pick a style and generate a background. Names, date and venue are added automatically.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Style
          <select className="input mt-1" value={style} onChange={(event) => setStyle(event.target.value)} disabled={busy}>
            {STYLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label className="text-sm">
          Extra ideas (optional)
          <input className="input mt-1" value={notes} maxLength={200} disabled={busy} placeholder="e.g. peacock feathers, jasmine"
            onChange={(event) => setNotes(event.target.value)} />
        </label>
      </div>
      {error && <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-outline" onClick={generate} disabled={busy || disabled}>
          {busy && <Spinner />}
          {image ? 'Regenerate' : 'Generate design'}
        </button>
        {image && (
          <button type="button" className="btn btn-primary" onClick={use} disabled={busy || disabled || used}>
            {used ? 'Selected' : 'Use this design'}
          </button>
        )}
      </div>
      {busy && <p role="status" className="text-sm text-stone-600">Creating your design. This can take up to a minute.</p>}
      {image && !busy && (
        <div className="space-y-1">
          <img src={image} alt="AI generated card background" className="max-h-80 w-full rounded border object-contain" />
          {used && <p role="status" className="text-sm text-stone-600">Design selected. Save the template to keep it.</p>}
        </div>
      )}
    </section>
  );
}
