import { useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { whatsappUrl } from '../../lib/format';
import { cardFrameToPdf } from '../../lib/cardPdf';
import { saveBlob } from '../../api/endpoints';

export default function CardActions({ invite }) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');
  const [attempt, setAttempt] = useState(0);
  const toast = useToast();
  const caption = `Confirm your family: ${invite.inviteLink}`;

  useEffect(() => {
    if (!invite.gifUrl) return undefined;
    const controller = new AbortController();
    setFile(null);
    setError('');
    const timeout = window.setTimeout(() => {
      controller.abort();
      setError('The card download took too long. Please try again.');
    }, 30000);
    async function load() {
      try {
        const response = await fetch(invite.gifUrl, { signal: controller.signal, referrerPolicy: 'no-referrer' });
        if (!response.ok) throw new Error('Card unavailable');
        const blob = await response.blob();
        if (!blob.size || !blob.type.startsWith('image/')) throw new Error('Unexpected card file');
        const extension = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'gif';
        if (!controller.signal.aborted) setFile(new File([blob], `invitation.${extension}`, { type: blob.type }));
      } catch {
        if (!controller.signal.aborted) setError('The card file could not be downloaded.');
      } finally {
        window.clearTimeout(timeout);
      }
    }
    load();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [invite.gifUrl, attempt]);

  if (!invite.gifUrl) return <p role="alert" className="text-sm text-red-700">This invitation has no card file. Regenerate the card to download it.</p>;
  const canShare = file && navigator.canShare?.({ files: [file], text: caption });
  const cloudinaryCard = /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(invite.gifUrl);
  const canExportFrame = invite.hasStoredCard && (cloudinaryCard || Boolean(file));
  const directDownload = cloudinaryCard
    ? invite.gifUrl.replace('/image/upload/', '/image/upload/fl_attachment:invitation/') : invite.gifUrl;

  async function exportFrame(format) {
    setExporting(format);
    try {
      if (!cloudinaryCard) {
        const frame = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = frame.width;
        canvas.height = frame.height;
        try {
          canvas.getContext('2d').drawImage(frame, 0, 0);
        } finally {
          frame.close();
        }
        const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!png) throw new Error('Could not convert first frame');
        saveBlob(format === 'PDF' ? await cardFrameToPdf(png) : png, `invitation.${format.toLowerCase()}`);
        return;
      }
      const url = invite.gifUrl.replace('/image/upload/', '/image/upload/pg_1,f_png/');
      const response = await fetch(url, { referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('Export unavailable');
      const blob = await response.blob();
      if (blob.type !== 'image/png') throw new Error('Unexpected export format');
      saveBlob(format === 'PDF' ? await cardFrameToPdf(blob) : blob, `invitation.${format.toLowerCase()}`);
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
        <button type="button" className="btn btn-outline btn-sm" disabled={!file} onClick={() => {
          try {
            saveBlob(file, file.name);
          } catch {
            toast.error('The browser couldn’t start the card download. Please try again.');
          }
        }}>
          {invite.hasStoredCard || file?.type === 'image/gif' ? 'Download GIF' : 'Download card'}
        </button>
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
      {error && <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-red-700">{error}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setAttempt((value) => value + 1)}>Retry card file</button>
        {directDownload && <a className="btn btn-outline btn-sm" href={directDownload} target="_blank" rel="noreferrer">Open direct GIF download</a>}
      </div>}
      {!error && !file && <p role="status" className="text-sm">Preparing the card file…</p>}
      {file && !canShare && <p className="text-xs text-stone-600">Download the card and attach it to the WhatsApp message.</p>}
    </div>
  );
}
