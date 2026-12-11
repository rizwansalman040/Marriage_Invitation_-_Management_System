import PreviewImage from '../ui/PreviewImage';
import { useEffect, useState } from 'react';
import { getErrorMessage } from '../../api/axios';
import ConfirmDialog from '../ui/ConfirmDialog';
import Pagination from '../ui/Pagination';

export default function SharedMedia({ api, onSelect, selectLabel, disabled = false, expanded = false, kind, refresh = 0, browseLabel = 'Browse shared library', selectedId }) {
  const [open, setOpen] = useState(expanded || !onSelect);
  const [view, setView] = useState('visible');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [pending, setPending] = useState('');
  const [toDelete, setToDelete] = useState(null);
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setResult(null);
    setError('');
    setLoadFailed(false);
    api.listMedia({ view, page, limit: 12, kind }).then((data) => {
      if (active) setResult(data);
    }).catch((err) => {
      if (active) {
        setError(getErrorMessage(err));
        setLoadFailed(true);
      }
    });
    return () => { active = false; };
  }, [api, open, page, revision, view, kind, refresh]);

  async function change(asset, action) {
    setPending(asset._id);
    setError('');
    try {
      await api[action](asset._id);
      setToDelete(null);
      if (result.assets.length === 1 && page > 1) setPage(page - 1);
      else setRevision((value) => value + 1);
    } catch (err) {
      setToDelete(null);
      setError(getErrorMessage(err));
    } finally {
      setPending('');
    }
  }

  return (
    <div className="space-y-2">
      {onSelect && !expanded && <button type="button" className="btn btn-outline btn-sm" aria-expanded={open}
        onClick={() => { setOpen(!open); if (!open) setResult(null); }}>
        {open ? 'Close picker' : browseLabel}
      </button>}
      {open && (
        <div className="space-y-3 rounded-lg border border-ivory-300 p-3">
          <label className="block text-sm">Library view
            <select className="input" value={view} onChange={(event) => {
              setResult(null);
              setPage(1);
              setView(event.target.value);
            }}>
              <option value="visible">Visible to me</option>
              <option value="hidden">Hidden by me</option>
              {api.deleteMedia && <option value="all">All shared artwork</option>}
            </select>
          </label>
          {error && <div className="space-y-2">
            <p role="alert" className="text-sm text-red-700">{error}</p>
            {loadFailed && <button type="button" className="btn btn-outline btn-sm"
              onClick={() => setRevision((value) => value + 1)}>Try again</button>}
          </div>}
          {!result && !error && <p role="status" className="text-sm">Loading artwork…</p>}
          {result?.assets.length === 0 && <p className="text-sm text-stone-600">No artwork in this view.</p>}
          <ul className="grid grid-cols-2 gap-2">
            {result?.assets.map((asset) => (
              <li key={asset._id} className="min-w-0 rounded border border-ivory-300 p-2">
                <PreviewImage src={asset.url} alt="" loading="lazy" className="h-24 w-full rounded object-contain" />
                <p className="truncate text-xs font-medium" title={asset.name}>{asset.name}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {onSelect && view !== 'hidden' && <button type="button" className="btn btn-outline btn-sm" disabled={disabled || Boolean(pending)}
                    onClick={() => { onSelect(asset); if (!expanded) setOpen(false); }}
                    aria-pressed={selectedId === asset._id}>{selectedId === asset._id ? 'Selected' : selectLabel}</button>}
                  {view !== 'all' && <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(pending)}
                    onClick={() => change(asset, view === 'hidden' ? 'restoreMedia' : 'hideMedia')}>
                    {view === 'hidden' ? 'Restore' : 'Hide for me'}
                  </button>}
                  {api.deleteMedia && <button type="button" className="btn btn-danger btn-sm" disabled={Boolean(pending)}
                    onClick={() => setToDelete(asset)}>Delete permanently</button>}
                </div>
              </li>
            ))}
          </ul>
          {result && <Pagination pagination={result.pagination} onPage={setPage} />}
        </div>
      )}
      <ConfirmDialog open={Boolean(toDelete)} title="Permanently delete this artwork?" danger busy={Boolean(pending)}
        message="This removes the artwork from every user’s library. Artwork used by a saved template must be replaced or removed first."
        confirmLabel="Delete permanently" onConfirm={() => change(toDelete, 'deleteMedia')} onCancel={() => setToDelete(null)} />
    </div>
  );
}
