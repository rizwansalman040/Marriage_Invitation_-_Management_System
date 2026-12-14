import { createPortal } from 'react-dom';
import PreviewImage from '../ui/PreviewImage';
import { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../../api/axios';
import { DEFAULT_COLORS, formatDate } from '../../lib/format';
import SharedMedia from './SharedMedia';

const LABELS = { title: 'Event title', couple: 'Couple names', guest: 'Family name', message: 'Message', date: 'Event date', venue: 'Venue' };
const MAX_LAYERS = 16;
const textLayer = (field = '', y = 50, size = 5) => ({
  id: field || crypto.randomUUID(), kind: 'text', x: 50, y, width: 88, height: 10, rotation: 0,
  field, text: field ? '' : 'Your text', color: '#fff8ec', font: 'Georgia', size, bold: false, italic: false,
});
export function textStyle(field, fontStyle, colors = DEFAULT_COLORS) {
  return {
    font: ['modern', 'bold'].includes(fontStyle) ? 'Arial' : 'Georgia',
    bold: field === 'title' || fontStyle === 'bold',
    italic: field === 'message' || fontStyle === 'elegant',
    color: field === 'title' ? colors.accent : colors.text,
  };
}

const starter = (values) => [
  textLayer('title', 9, 5.8), textLayer('couple', 20, 7.4), textLayer('message', 66, 3.2),
  textLayer('date', 78, 4.2), textLayer('venue', 85, 3.4),
].map((layer) => ({ ...layer, ...textStyle(layer.field, values.fontStyle, values.themeColors) }));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const label = (layer) => layer.kind === 'text' ? (LABELS[layer.field] || layer.text || 'Text') : layer.kind.toUpperCase();

function readDraft(key) {
  if (!key) return { draft: null, problem: '' };
  try {
    const saved = localStorage.getItem(key);
    if (!saved) return { draft: null, problem: '' };
    const value = JSON.parse(saved);
    if (value === null || Array.isArray(value)) return { draft: value, problem: '' };
  } catch {
    // A blocked browser store or an unreadable draft should leave the editor usable.
  }
  return { draft: null, problem: 'The local layout draft couldn’t be read. You can still edit the saved template.' };
}

export function LayerCanvas({ values, imageUrl, layers, familyName, selected, onSelect, onStart, onMove, onEnd, onCancel, onNudge }) {
  const fields = {
    title: values.eventTitle || 'Event title',
    couple: [values.brideName, values.groomName].filter(Boolean).join(' & ') || 'Bride & Groom',
    guest: familyName || 'Sample Family',
    message: values.message || '',
    date: [formatDate(values.eventDate), values.eventTime].filter(Boolean).join(' at ') || 'Event date',
    venue: values.venue || 'Venue',
  };
  const content = (layer) => layer.kind === 'text'
    ? <span className="w-full whitespace-pre-wrap break-words">{layer.field ? fields[layer.field] : layer.text}</span>
    : <PreviewImage draggable={false} src={layer.url} alt="" className="pointer-events-none h-full w-full object-contain" />;

  return (
    <div className="relative isolate w-full overflow-hidden rounded-lg border border-ivory-300"
      style={{ containerType: 'inline-size', aspectRatio: `${values.cardWidth || 1000} / ${values.cardHeight || 1400}`, background: values.themeColors?.primary || '#7a1f2b' }}
      onPointerMove={onMove} onPointerUp={onEnd} onPointerCancel={onCancel} onLostPointerCapture={onCancel}>
      {imageUrl && <PreviewImage src={imageUrl} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover" />}
      <div className="pointer-events-none absolute inset-0 bg-black/20" />
      {familyName && !layers.some((item) => item.field === 'guest') && (
        <div className="absolute inset-x-0 top-[51%] z-10 -translate-y-1/2 text-center text-[5cqw]" style={{ color: values.themeColors?.accent }}>{familyName}</div>
      )}
      {layers.map((layer) => {
        if (layer.field === 'message' && !fields.message) return null;
        const style = {
          left: `${layer.x}%`, top: `${layer.y}%`, width: `${layer.width}%`,
          height: layer.kind === 'text' ? undefined : `${layer.height}%`,
          transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
          color: layer.color, fontFamily: layer.font,
          fontSize: `${layer.size || 4}cqw`, fontWeight: layer.bold ? 700 : 400, fontStyle: layer.italic ? 'italic' : 'normal',
        };
        return (
          <div key={layer.id} style={{ ...style, zIndex: selected === layer.id ? 1 : undefined }} className="absolute grid place-items-center text-center leading-tight">
            {onSelect ? (
              <>
                <button type="button" aria-label={`Select ${label(layer)} layer`} aria-pressed={selected === layer.id}
                  className={`grid h-full min-h-5 w-full touch-none cursor-move select-none place-items-center ${selected === layer.id ? 'outline outline-2 outline-sky-400' : 'hover:outline hover:outline-1 hover:outline-white'}`}
                  onKeyDown={(event) => onNudge(event, layer)}
                  onClick={() => onSelect(layer.id)} onPointerDown={(event) => onStart(event, layer, 'move')}>
                  {content(layer)}
                </button>
                {selected === layer.id && (
                  <>
                    <button type="button" aria-label="Drag to resize layer"
                      className="absolute -bottom-2 -right-2 h-5 w-5 touch-none cursor-nwse-resize rounded border-2 border-white bg-sky-600"
                      onPointerDown={(event) => onStart(event, layer, 'resize')} />
                    <button type="button" aria-label="Drag to rotate layer"
                      className="absolute -top-6 left-1/2 h-5 w-5 -translate-x-1/2 touch-none cursor-grab rounded-full border-2 border-white bg-sky-600 text-xs leading-none text-white"
                      onPointerDown={(event) => onStart(event, layer, 'rotate')}>↻</button>
                  </>
                )}
              </>
            ) : content(layer)}
          </div>
        );
      })}
    </div>
  );
}

export default function LayerEditor({ values, imageUrl, layers, onChange, draftKey, gifContainer, mediaApi, busy, setBusy }) {
  const [selected, setSelected] = useState('');
  const [history, setHistory] = useState({ past: [], future: [] });
  const [working, setWorking] = useState(null);
  const [originalDraft] = useState(() => readDraft(draftKey));
  const [savedDraft, setSavedDraft] = useState(originalDraft.draft);
  const [draftProblem, setDraftProblem] = useState(originalDraft.problem);
  const [draftStatus, setDraftStatus] = useState('');
  const [uploading, setUploading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [pendingMedia, setPendingMedia] = useState(null);
  const gesture = useRef(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => () => {
    if (pendingMedia) URL.revokeObjectURL(pendingMedia.preview);
  }, [pendingMedia]);
  const current = layers || starter(values);
  const active = current.find((layer) => layer.id === selected);

  function commit(next) {
    setHistory(({ past }) => ({ past: [...past.slice(-39), layers], future: [] }));
    apply(next);
  }

  function apply(next) {
    onChange(next);
    if (!draftKey) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify(next));
      setDraftProblem('');
      setDraftStatus('Layout draft saved on this device.');
    } catch {
      setDraftStatus('');
      setDraftProblem('This browser couldn’t save the local draft. Save the template to keep your changes.');
    }
  }

  function step(direction) {
    const { past, future } = history;
    if (direction === 'undo' && past.length) {
      apply(past.at(-1));
      setHistory({ past: past.slice(0, -1), future: [layers, ...future] });
    } else if (direction === 'redo' && future.length) {
      apply(future[0]);
      setHistory({ past: [...past, layers], future: future.slice(1) });
    }
  }

  function replace(layer, patch) {
    commit(current.map((item) => item.id === layer.id ? { ...item, ...patch } : item));
  }

  function nudge(event, layer) {
    const delta = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key];
    if (!delta || gesture.current) return;
    event.preventDefault();
    const amount = event.shiftKey ? 2 : 0.25;
    setSelected(layer.id);
    replace(layer, { x: clamp(layer.x + delta[0] * amount, 0, 100), y: clamp(layer.y + delta[1] * amount, 0, 100) });
  }

  function start(event, layer, mode) {
    if (event.button !== 0 || gesture.current || uploading) return;
    const canvas = event.currentTarget.closest('[data-layer-workspace]').firstElementChild;
    const bounds = canvas.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(layer.id);
    const centerX = bounds.left + bounds.width * layer.x / 100;
    const centerY = bounds.top + bounds.height * layer.y / 100;
    const startAngle = Math.atan2(event.clientY - centerY, event.clientX - centerX);
    gesture.current = { layer, mode, bounds, centerX, centerY, startAngle, startX: event.clientX, startY: event.clientY, pointer: event.pointerId };
  }

  function move(event) {
    const drag = gesture.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    const { layer, bounds, startX, startY, mode, centerX, centerY, startAngle } = drag;
    const dx = (event.clientX - startX) * 100 / bounds.width;
    const dy = (event.clientY - startY) * 100 / bounds.height;
    if (Math.abs(dx) + Math.abs(dy) < 0.2 && !drag.next) return;
    if (mode === 'rotate') {
      const angle = Math.atan2(event.clientY - centerY, event.clientX - centerX);
      const rotation = layer.rotation + (angle - startAngle) * 180 / Math.PI;
      drag.next = { ...layer, rotation: ((rotation + 540) % 360) - 180 };
    } else if (mode === 'resize') {
      const size = layer.kind === 'text' ? { size: clamp(layer.size + dx / 3, 1, 20) } : {};
      drag.next = { ...layer, width: clamp(layer.width + dx * 2, 5, 100), height: clamp(layer.height + dy * 2, 5, 100), ...size };
    } else {
      drag.next = { ...layer, x: clamp(layer.x + dx, 0, 100), y: clamp(layer.y + dy, 0, 100) };
    }
    setWorking(drag.next);
  }

  function end(event, cancelled = false) {
    const drag = gesture.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    gesture.current = null;
    setWorking(null);
    if (!cancelled && drag.next) replace(drag.layer, drag.next);
  }

  function reorder(offset) {
    const index = current.indexOf(active);
    const target = index + offset;
    if (target < 0 || target >= current.length) return;
    const next = [...current];
    [next[index], next[target]] = [next[target], next[index]];
    commit(next);
  }

  function add(layer) {
    if (current.length >= MAX_LAYERS) return;
    commit([...current, layer]);
    setSelected(layer.id);
  }

  function addMedia(url) {
    add({ id: crypto.randomUUID(), kind: 'gif', url, x: 50, y: 36, width: 24, height: 18, rotation: 0 });
  }

  function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024 || file.type !== 'image/gif') {
      setPendingMedia(null);
      setError('Choose a GIF up to 5 MB.');
      return;
    }
    setError('');
    setPendingMedia({ file, preview: URL.createObjectURL(file) });
  }

  async function upload() {
    setUploading(true);
    setBusy(true);
    setError('');
    try {
      const { url } = await mediaApi.uploadLayer(pendingMedia.file, 'gif');
      if (!mounted.current) return;
      addMedia(url);
      setRevision((v) => v + 1);
      setPendingMedia(null);
    } catch (err) {
      if (mounted.current) setError(getErrorMessage(err));
    } finally {
      setBusy(false);
      if (mounted.current) setUploading(false);
    }
  }

  const numeric = (name, field, min, max) => (
    <label key={field} className="text-xs text-stone-700">{name}
      <input key={`${active.id}-${field}-${active[field]}`} className="input" type="number" min={min} max={max} step="0.1"
        defaultValue={Number(active[field].toFixed(1))} onBlur={(event) => {
          const value = event.target.valueAsNumber;
          if (Number.isFinite(value) && value !== Number(active[field].toFixed(1))) replace(active, { [field]: clamp(value, min, max) });
        }} />
    </label>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-outline btn-sm" disabled={uploading || !history.past.length} onClick={() => step('undo')}>Undo</button>
        <button type="button" className="btn btn-outline btn-sm" disabled={uploading || !history.future.length} onClick={() => step('redo')}>Redo</button>
        {savedDraft && <button type="button" className="btn btn-outline btn-sm" disabled={uploading} onClick={() => { commit(savedDraft); setSavedDraft(null); }}>Restore draft</button>}
        <button type="button" className="btn btn-outline btn-sm" disabled={!layers || uploading}
          onClick={() => { commit(null); setSelected(''); }}>Reset layout</button>

        <button type="button" className="btn btn-outline btn-sm" disabled={uploading || current.length >= MAX_LAYERS} onClick={() => add(textLayer())}>Add text</button>
      </div>
      {gifContainer && createPortal(
        <fieldset className="space-y-2 rounded-lg border border-ivory-300 p-3" disabled={busy}>
          <legend className="label">GIF stickers (optional)</legend>
          <p className="hint">Upload a GIF up to 5 MB to the shared library or use a saved one. Drag, resize or rotate it in the preview.</p>
          <input type="file" aria-label="Choose GIF sticker" accept="image/gif" className="input" onChange={choose} disabled={current.length >= MAX_LAYERS} />
          {pendingMedia && (
            <div className="flex flex-wrap items-center gap-2">
              <PreviewImage src={pendingMedia.preview} alt="GIF sticker preview" className="h-20 w-20 object-contain" />
              <button type="button" className="btn btn-primary btn-sm" disabled={current.length >= MAX_LAYERS} onClick={upload}>
                {uploading ? 'Uploading...' : 'Upload and add GIF'}
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setPendingMedia(null)}>Cancel</button>
            </div>
          )}
          {error && <p role="alert" className="field-error">{error}</p>}
          {current.length >= MAX_LAYERS && <p className="hint">Remove a layer to add another sticker.</p>}
          <SharedMedia api={mediaApi} kind="gif" refresh={revision} browseLabel="Browse saved GIFs" selectLabel="Add this GIF"
            disabled={busy || current.length >= MAX_LAYERS} onSelect={(asset) => addMedia(asset.url)} />
        </fieldset>, gifContainer)}
          <div data-layer-workspace>
            <LayerCanvas values={values} imageUrl={imageUrl} layers={current.map((layer) => working?.id === layer.id ? working : layer)}
              selected={selected} onSelect={setSelected} onStart={start} onMove={move} onEnd={end} onNudge={nudge} onCancel={(event) => end(event, true)} />
          </div>
          <div className="flex max-h-28 flex-wrap gap-2 overflow-auto" aria-label="Layers, topmost first">
            {[...current].reverse().filter((layer) => layer.field !== 'message' || values.message).map((layer) => (
              <button key={layer.id} type="button" aria-pressed={selected === layer.id}
                className={`btn btn-sm max-w-48 truncate ${selected === layer.id ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setSelected(layer.id)}>{label(layer)}</button>
            ))}
          </div>
          {active && <fieldset disabled={uploading} className="space-y-2">
            <legend className="label">Selected layer</legend>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-outline btn-sm" disabled={current.at(-1) === active} onClick={() => reorder(1)}>Bring forward</button>
              <button type="button" className="btn btn-outline btn-sm" disabled={current[0] === active} onClick={() => reorder(-1)}>Send backward</button>
              <button type="button" className="btn btn-outline btn-sm" disabled={current.length >= MAX_LAYERS} onClick={() => add({ ...active, id: crypto.randomUUID(), x: clamp(active.x + 4, 0, 100), y: clamp(active.y + 4, 0, 100) })}>Duplicate</button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => { commit(current.filter((layer) => layer !== active)); setSelected(''); }}>Delete</button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {numeric('X (%)', 'x', 0, 100)}{numeric('Y (%)', 'y', 0, 100)}{numeric('Rotation (°)', 'rotation', -180, 180)}
              {numeric('Width (%)', 'width', 5, 100)}
              {active.kind === 'text' ? numeric('Font size (%)', 'size', 1, 20) : numeric('Height (%)', 'height', 5, 100)}
            </div>
            {active.kind === 'text' && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label>Content<select className="input" value={active.field} onChange={(event) => replace(active, { field: event.target.value })}>
                  <option value="">Custom text</option>
                  {Object.entries(LABELS).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                </select></label>
                <label>Font<select className="input" value={active.font} onChange={(event) => replace(active, { font: event.target.value })}>
                  <option>Georgia</option><option>Arial</option>
                </select></label>
                {!active.field && <label className="col-span-2">Text<textarea className="input" maxLength={160} value={active.text} onChange={(event) => replace(active, { text: event.target.value })} /></label>}
                <label>Color <input type="color" value={active.color} onChange={(event) => replace(active, { color: event.target.value })} /></label>
                <div className="flex gap-2">
                  <label><input type="checkbox" checked={active.bold} onChange={(event) => replace(active, { bold: event.target.checked })} /> Bold</label>
                  <label><input type="checkbox" checked={active.italic} onChange={(event) => replace(active, { italic: event.target.checked })} /> Italic</label>
                </div>
              </div>
            )}
          </fieldset>}
      {draftProblem && <p role="alert" className="text-sm text-red-700">{draftProblem}</p>}
      {draftStatus && <p role="status" className="text-xs text-stone-600">{draftStatus}</p>}
    </div>
  );
}
