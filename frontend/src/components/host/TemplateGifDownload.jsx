import { useState } from 'react';
import { getErrorMessage } from '../../api/axios';
import { saveBlob } from '../../api/endpoints';

const TYPES = { gif: 'image/gif', jpeg: 'image/jpeg' };

/** Downloads a stored template export. The file must really be the requested type (no renamed JPEGs). */
export async function startTemplateDownload(url, format = 'gif') {
  const response = await fetch(url, { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('File delivery failed');
  const file = await response.blob();
  if (!file.size || file.type !== TYPES[format]) throw new Error('Unexpected download type');
  saveBlob(file, `invitation-template.${format === 'jpeg' ? 'jpg' : 'gif'}`);
}

export const startTemplateGifDownload = (url) => startTemplateDownload(url, 'gif');

/** Buttons that render and download the template as a JPEG (still) or a GIF (animated when motion is on). */
export default function TemplateGifDownload({ api, templateId }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');

  async function download(format) {
    setBusy(format);
    setError('');
    setFallbackUrl('');
    try {
      const { url } = await api.getTemplateGif(templateId, format);
      try {
        await startTemplateDownload(url, format);
      } catch {
        setError(`The ${format.toUpperCase()} was created, but the file couldn’t be downloaded here. Use the direct link.`);
        setFallbackUrl(url);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(busy)} onClick={() => download('jpeg')}>
          {busy === 'jpeg' ? 'Preparing JPEG…' : 'Download JPEG'}
        </button>
        <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(busy)} onClick={() => download('gif')}>
          {busy === 'gif' ? 'Preparing GIF…' : 'Download GIF'}
        </button>
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
      {fallbackUrl && <a className="mt-1 block text-xs underline" href={fallbackUrl} target="_blank" rel="noreferrer">Open direct download</a>}
    </div>
  );
}
