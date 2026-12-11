import { useState } from 'react';
import { getErrorMessage } from '../../api/axios';

export function startTemplateGifDownload(url) {
  const link = document.createElement('a');
  link.href = url;
  link.download = 'invitation-template.gif';
  link.rel = 'noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export default function TemplateGifDownload({ api, templateId }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');

  async function download() {
    setBusy(true);
    setError('');
    try {
      const { url } = await api.getTemplateGif(templateId);
      setDownloadUrl(url);
      startTemplateGifDownload(url);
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
      {downloadUrl && <p className="mt-1 text-xs">
        <a href={downloadUrl} download="invitation-template.gif" rel="noreferrer" className="underline">Download again</a>
      </p>}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
}
