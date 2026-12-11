import PreviewImage from '../ui/PreviewImage';
import { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../../api/axios';
import { formatDate } from '../../lib/format';
import SharedMedia from './SharedMedia';

const LABELS = { title: 'Event title', couple: 'Couple names', guest: 'Family name', date: 'Event date', venue: 'Venue' };
const TOOLS = ['text', 'image', 'sticker'];
const MAX_LAYERS = 16;
const textLayer = (field = '', y = 50, size = 5) => ({
  id: crypto.randomUUID(), kind: 'text', x: 50, y, width: 88, height: 10, rotation: 0,
  field, text: field ? '' : 'Your text', color: '#fff8ec', font: 'Georgia', size, bold: false, italic: false,
});
const starter = () => [
  textLayer('title', 10, 5.8), textLayer('couple', 22, 7.4), textLayer('guest', 50),
  textLayer('date', 72, 4.2), textLayer('venue', 81, 3.4),
];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const label = (layer) => layer.kind === 'text' ? (LABELS[layer.field] || layer.text || 'Text') : layer.kind.toUpperCase();

function readDraft(key) {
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

export function LayerCanvas({ values, imageUrl, layers, selected, onSelect, onStart, onMove, onEnd, onCancel }) {
  const fields = {
    title: values.eventTitle || 'Event title',
    couple: [values.brideName, values.groomName].filter(Boolean).join(' & ') || 'Bride & Groom',
    guest: 'Sample Family',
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
      {layers.map((layer) => {
        const style = {
          left: `${layer.x}%`, top: `${layer.y}%`, width: `${layer.width}%`,
          height: layer.kind === 'text' ? undefined : `${layer.height}%`,
          transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
          color: layer.color, fontFamily: layer.font,
          fontSize: `${layer.size || 4}cqw`, fontWeight: layer.bold ? 700 : 400, fontStyle: layer.italic ? 'italic' : 'normal',
        };
        return (
          <div key={layer.id} style={style} className="absolute grid place-items-center text-center leading-tight">
            {onSelect ? (
              <>
                <button type="button" aria-label={`Select ${label(layer)} layer`} aria-pressed={selected === layer.id}
                  className={`grid h-full min-h-5 w-full touch-none cursor-move select-none place-items-center ${selected === layer.id ? 'outline outline-2 outline-sky-400' : 'hover:outline hover:outline-1 hover:outline-white'}`}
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

export default function LayerEditor({ values, imageUrl, layers, onChange, draftKey, onUpload, mediaApi, mediaRefresh }) {
  const [selected, setSelected] = useState('');
  const [history, setHistory] = useState({ past: [], future: [] });
  const [working, setWorking] = useState(null);
  const [originalDraft] = useState(() => readDraft(draftKey));
  const [savedDraft, setSavedDraft] = useState(originalDraft.draft);
  const [draftProblem, setDraftProblem] = useState(originalDraft.problem);
  const [draftStatus, setDraftStatus] = useState('');
  const [uploading, setUploading] = useState(false);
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
  const current = layers || [];
  const active = current.find((layer) => layer.id === selected);

  function commit(next) {
    setHistory(({ past }) => ({ past: [...past.slice(-39), layers], future: [] }));
    apply(next);
  }

  function apply(next) {
    onChange(next);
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

  function addMedia(url, kind) {
    add({ id: crypto.randomUUID(), kind, url, x: 50, y: 45, width: 35, height: 30, rotation: 0 });
  }

  function choose(event, kind) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Choose a PNG, JPG or WebP up to 5 MB. Upload animated GIFs in the GIF section.');
      return;
    }
    setError('');
    setPendingMedia({ kind, file, preview: URL.createObjectURL(file) });
  }

  async function upload() {
    setUploading(true);
    setError('');
    try {
      const { url } = await onUpload(pendingMedia.file, pendingMedia.kind);
      if (!mounted.current) return;
      addMedia(url, pendingMedia.kind);
      setPendingMedia(null);
    } catch (err) {
      if (mounted.current) setError(getErrorMessage(err));
    } finally {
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
      </div>
      {layers === null ? (
        <button type="button" className="btn btn-primary btn-sm" onClick={() => commit(starter())}>Start editing layers</button>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {TOOLS.map((kind) => kind === 'text'
              ? <button key={kind} type="button" className="btn btn-outline btn-sm" disabled={uploading || current.length >= MAX_LAYERS} onClick={() => add(textLayer())}>Add text</button>
              : <label key={kind} className="btn btn-outline btn-sm cursor-pointer">
                Add {kind}
                <input type="file" className="sr-only" disabled={uploading || current.length >= MAX_LAYERS}
                  accept="image/png,image/jpeg,image/webp" onChange={(event) => choose(event, kind)} />
              </label>)}
          </div>
          <SharedMedia api={mediaApi} kind="gif" refresh={mediaRefresh} browseLabel="Add GIF" selectLabel="Add this GIF"
            disabled={uploading || current.length >= MAX_LAYERS} onSelect={(asset) => addMedia(asset.url, 'gif')} />
          {pendingMedia && (
            <div className="flex flex-wrap items-center gap-2" aria-label="Layer upload preview">
              <PreviewImage src={pendingMedia.preview} alt="Selected layer preview" className="h-20 w-20 object-contain" />
              <p className="text-xs text-stone-600">This upload will appear in the shared library.</p>
              <button type="button" className="btn btn-primary btn-sm" disabled={uploading || current.length >= MAX_LAYERS} onClick={upload}>
                {uploading ? 'Uploading…' : 'Upload layer'}
              </button>
              <button type="button" className="btn btn-outline btn-sm" disabled={uploading} onClick={() => setPendingMedia(null)}>Cancel</button>
            </div>
          )}
          <div data-layer-workspace>
            <LayerCanvas values={values} imageUrl={imageUrl} layers={current.map((layer) => working?.id === layer.id ? working : layer)}
              selected={selected} onSelect={setSelected} onStart={start} onMove={move} onEnd={end} onCancel={(event) => end(event, true)} />
          </div>
          <div className="flex max-h-28 flex-wrap gap-2 overflow-auto" aria-label="Layers, topmost first">
            {[...current].reverse().map((layer) => (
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
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {draftProblem && <p role="alert" className="text-sm text-red-700">{draftProblem}</p>}
      {draftStatus && <p role="status" className="text-xs text-stone-600">{draftStatus}</p>}
    </div>
  );
}
