import { useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { whatsappUrl } from '../../lib/format';
import { cardFrameToPdf } from '../../lib/cardPdf';

function saveCard(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function CardActions({ invite }) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');
  const toast = useToast();
  const caption = `Confirm your family: ${invite.inviteLink}`;

  useEffect(() => {
    if (!invite.gifUrl) return undefined;
    const controller = new AbortController();
    setFile(null);
    setError('');
    async function load() {
      try {
        const response = await fetch(invite.gifUrl, { signal: controller.signal, referrerPolicy: 'no-referrer' });
        if (!response.ok) throw new Error('Card unavailable');
        const blob = await response.blob();
        const extension = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'gif';
        if (!controller.signal.aborted) setFile(new File([blob], `invitation.${extension}`, { type: blob.type }));
      } catch {
        if (!controller.signal.aborted) setError('The card file could not be downloaded.');
      }
    }
    load();
    return () => controller.abort();
  }, [invite.gifUrl]);

  if (!invite.gifUrl) return null;
  const canShare = file && navigator.canShare?.({ files: [file], text: caption });
  const canExportFrame = invite.hasStoredCard && /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(invite.gifUrl);
  const gifDownload = canExportFrame ? invite.gifUrl.replace('/image/upload/', '/image/upload/fl_attachment:invitation/') : '';

  async function exportFrame(format) {
    setExporting(format);
    try {
      const url = invite.gifUrl.replace('/image/upload/', '/image/upload/pg_1,f_png/');
      const response = await fetch(url, { referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('Export unavailable');
      const blob = await response.blob();
      if (blob.type !== 'image/png') throw new Error('Unexpected export format');
      saveCard(format === 'PDF' ? await cardFrameToPdf(blob) : blob, `invitation.${format.toLowerCase()}`);
    } catch {
      toast.error(`The ${format} could not be downloaded. Please try again.`);
    } finally {
      setExporting('');
    }
  }

  async function share() {
    try {
      await navigator.share({ files: [file], text: caption });
    } catch (err) {
      if (err.name !== 'AbortError') toast.error('Sharing failed. Download the card and attach it in WhatsApp.');
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {gifDownload ? <a className="btn btn-outline btn-sm" href={gifDownload} download="invitation.gif" rel="noreferrer">Download GIF</a> :
        <button type="button" className="btn btn-outline btn-sm" disabled={!file} onClick={() => saveCard(file, file.name)}>
          {file?.type === 'image/gif' ? 'Download GIF' : 'Download card'}
        </button>}
        {canExportFrame && ['PNG', 'PDF'].map((format) => (
          <button key={format} type="button" className="btn btn-outline btn-sm" disabled={Boolean(exporting)} onClick={() => exportFrame(format)}>
            {exporting === format ? `Preparing ${format}…` : `Download ${format}`}
          </button>
        ))}
        {canShare ? (
          <button type="button" className="btn btn-emerald btn-sm" onClick={share}>Share card</button>
        ) : (
          <a className="btn btn-emerald btn-sm" href={whatsappUrl(caption)} target="_blank" rel="noreferrer">Open WhatsApp with caption</a>
        )}
      </div>
      {error && !gifDownload && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!error && !file && <p role="status" className="text-sm">Preparing the card file…</p>}
      {file && !canShare && <p className="text-xs text-stone-600">Download the card and attach it to the WhatsApp message.</p>}
    </div>
  );
}
