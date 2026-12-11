import PreviewImage from '../ui/PreviewImage';
import { useEffect, useState } from 'react';
import { getErrorMessage } from '../../api/axios';

export default function GifUpload({ api, onUploaded, onBusyChange }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uploaded, setUploaded] = useState('');
  useEffect(() => {
    if (!file) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function upload(selectedFile) {
    setBusy(true);
    onBusyChange(true);
    setError('');
    setUploaded('');
    try {
      await api.uploadLayer(selectedFile, 'gif');
      setFile(null);
      setUploaded(selectedFile.name);
      onUploaded();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
      onBusyChange(false);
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
          if ((!['', 'image/gif', 'application/octet-stream'].includes(chosen.type)) ||
              !/\.gif$/i.test(chosen.name) || chosen.size > 5 * 1024 * 1024) {
            setFile(null);
            setError('Choose a GIF up to 5 MB.');
            return;
          }
          setFile(chosen);
          upload(chosen);
        }} />
      {file && <div className="flex flex-wrap items-center gap-2">
        {preview && <PreviewImage src={preview} alt="New GIF preview" className="h-20 w-20 object-contain" />}
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => upload(file)}>
          {busy ? 'Uploading GIF…' : 'Retry GIF upload'}
        </button>
        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => setFile(null)}>Cancel</button>
      </div>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {uploaded && <p role="status" className="text-sm text-emerald-800">{uploaded} was uploaded. Choose Add GIF in the card editor to place it on the card.</p>}
    </div>
  );
}
