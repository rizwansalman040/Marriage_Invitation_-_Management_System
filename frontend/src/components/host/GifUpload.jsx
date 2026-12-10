import { useEffect, useState } from 'react';
import { getErrorMessage } from '../../api/axios';

export default function GifUpload({ api, onUploaded }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!file) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function upload() {
    setBusy(true);
    setError('');
    try {
      await api.uploadLayer(file, 'gif');
      setFile(null);
      onUploaded();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor="studio-gif-upload" className="label">Upload GIF</label>
      <input id="studio-gif-upload" type="file" className="input" accept="image/gif,.gif" disabled={busy}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          event.target.value = '';
          setError('');
          if (!chosen) return;
          if ((chosen.type && chosen.type !== 'image/gif') || !/\.gif$/i.test(chosen.name) || chosen.size > 5 * 1024 * 1024) {
            setError('Choose a GIF up to 5 MB.');
            return;
          }
          setFile(chosen);
        }} />
      {file && <div className="flex flex-wrap items-center gap-2">
        {preview && <img src={preview} alt="New GIF preview" className="h-20 w-20 object-contain" />}
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={upload}>
          {busy ? 'Uploading…' : 'Save GIF to library'}
        </button>
        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => setFile(null)}>Cancel</button>
      </div>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
