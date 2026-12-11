import { useState } from 'react';
import { getErrorMessage } from '../../api/axios';
import { saveBlob } from '../../api/endpoints';

export async function startTemplateGifDownload(url) {
  const response = await fetch(url, { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('GIF delivery failed');
  const gif = await response.blob();
  if (!gif.size || gif.type !== 'image/gif') throw new Error('Invalid GIF download');
  saveBlob(gif, 'invitation-template.gif');
}

export default function TemplateGifDownload({ api, templateId }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');

  async function download() {
    setBusy(true);
    setError('');
    setFallbackUrl('');
    try {
      const { url } = await api.getTemplateGif(templateId);
      try {
        await startTemplateGifDownload(url);
      } catch {
        setError('The GIF was generated, but the file couldn’t be downloaded. Try again.');
        setFallbackUrl(url);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={download}>
        {busy ? 'Preparing GIF…' : 'Download template GIF'}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
      {fallbackUrl && <a className="mt-1 block text-xs underline" href={fallbackUrl} target="_blank" rel="noreferrer">Open direct GIF download</a>}
    </div>
  );
}
