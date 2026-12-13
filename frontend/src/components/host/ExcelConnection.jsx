import { useEffect, useState } from 'react';
import { hostApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/axios';
import { env } from '../../config/env';
import { copyText } from '../../lib/format';

export default function ExcelConnection() {
  const [connected, setConnected] = useState(null);
  const [credentials, setCredentials] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const url = `${env.API_BASE_URL}/host/excel/guest-list.csv`;

  useEffect(() => {
    let active = true;
    hostApi.excelStatus().then((result) => {
      if (active) setConnected(result.connected);
    }).catch((err) => {
      if (active) setError(getErrorMessage(err));
    });
    return () => { active = false; };
  }, []);

  async function change(disconnect) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (disconnect) {
        await hostApi.disconnectExcel();
        setConnected(false);
        setCredentials(null);
      } else {
        setCredentials(await hostApi.connectExcel());
        setConnected(true);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy(value, label) {
    setNotice(await copyText(value) ? `${label} copied.` : `Select the ${label.toLowerCase()} and copy it manually.`);
  }

  return (
    <section className="card max-w-2xl space-y-4 p-5" aria-labelledby="excel-heading">
      <h2 id="excel-heading" className="text-2xl">Connect an Excel workbook</h2>
      <p className="text-sm">Load your family list into a worksheet (read-only: the sheet shows your data, it never changes it). Refresh the connection to see new RSVPs and edits.</p>
      <p className="text-xs text-stone-600">
        Each family has a Head row and its members. <strong>Family Total Guests</strong> is what the family confirmed (0 until they reply);
        <strong> Invited Guests</strong> is the number you entered; <strong>Invite Link</strong> is the family link to copy and send.
        Pending families also list the members you invited.
      </p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {connected === null && !error && <p role="status" className="text-sm">Checking connection…</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={busy || connected === null} onClick={() => change(false)}>
          {connected ? 'Generate replacement password' : 'Create Excel connection'}
        </button>
        {connected && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => change(true)}>Disconnect Excel</button>}
      </div>
      {connected && <>
        <label htmlFor="excel-feed-url" className="label">Excel connection URL</label>
        <div className="flex gap-2">
          <input id="excel-feed-url" className="input" value={url} readOnly onFocus={(event) => event.target.select()} />
          <button type="button" className="btn btn-outline" onClick={() => copy(url, 'URL')}>Copy URL</button>
        </div>
        {credentials ? <>
          <label htmlFor="excel-feed-password" className="label">Connection password</label>
          <div className="flex gap-2">
            <input id="excel-feed-password" className="input" value={credentials.password} readOnly onFocus={(event) => event.target.select()} />
            <button type="button" className="btn btn-outline" onClick={() => copy(credentials.password, 'Password')}>Copy password</button>
          </div>
          <p className="text-xs text-stone-600">The password is shown once. A replacement password disconnects any workbook using the old one.</p>
        </> : <p className="text-xs text-stone-600">Use your existing connection password or generate a replacement.</p>}
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>In Excel, open your workbook and choose <strong>Data → Get Data → From Web</strong>.</li>
          <li>Paste the connection URL. Choose <strong>Basic</strong> and enter <strong>rsvp</strong> as the username and your connection password.</li>
          <li>Choose <strong>Load</strong>. Use <strong>Data → Refresh All</strong> to update the worksheet, or enable refresh on open in the connection properties.</li>
          <li>If the first refresh fails, wait a minute and refresh again: a free hosting plan can take a short while to wake up.</li>
        </ol>
      </>}
      {notice && <p className="text-sm" role="status">{notice}</p>}
    </section>
  );
}
