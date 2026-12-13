import PreviewImage from '../components/ui/PreviewImage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { publicApi } from '../api/endpoints';
import { normalizeError } from '../api/axios';
import { DEFAULT_COLORS, FONT_CSS, RELATIONS, formatDate, relationLabel } from '../lib/format';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { Skeleton } from '../components/ui/Skeleton';
import Spinner from '../components/ui/Spinner';

const MAX_MEMBERS = 50;
const MAX_TOTAL = 200;
const MAX_KIDS = 20;

const MODES = [
  { id: 'detailed', label: 'Add family members' },
  { id: 'quick', label: 'Just enter total count' },
  { id: 'declined', label: 'Not attending' },
];

let rowCounter = 0;
const newRow = (member = {}) => {
  rowCounter += 1;
  return { key: `row-${rowCounter}`, name: member.name || '', relation: member.relation || 'spouse', kidsCount: member.kidsCount || 0 };
};

/** Stepper: minus / number / plus with limits, big touch targets for phones. */
function Stepper({ id, label, value, min, max, onChange }) {
  const clamp = (n) => Math.min(max, Math.max(min, n));
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <button type="button" aria-label={`Decrease ${label}`} className="btn btn-outline h-11 w-11 !px-0 text-lg" disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>&minus;</button>
      <input
        id={id}
        inputMode="numeric"
        className="input w-20 text-center"
        value={value}
        aria-label={label}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '');
          onChange(digits === '' ? min : clamp(Number(digits)));
        }}
      />
      <button type="button" aria-label={`Increase ${label}`} className="btn btn-outline h-11 w-11 !px-0 text-lg" disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>+</button>
    </div>
  );
}

export default function PublicInvite() {
  const { inviteToken } = useParams();
  const [state, setState] = useState({ status: 'loading', invite: null, event: null, error: '' });
  const [mode, setMode] = useState('detailed');
  const [familyHeadName, setFamilyHeadName] = useState('');
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(2);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [imageLoaded, setImageLoaded] = useState(false);
  const headingRef = useRef(null);

  const { invite, event } = state;
  useDocumentTitle(invite ? `Invitation for ${invite.familyHeadName}` : 'Your invitation');

  const inviteReady = Boolean(invite);
  useEffect(() => {
    if (inviteReady && window.location.hash === '#rsvp-heading') {
      headingRef.current?.scrollIntoView({ block: 'start' });
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [inviteReady, inviteToken]);

  const hydrate = useCallback((rsvp, invited) => {
    if (rsvp.status === 'pending' && invited) {
      // Start from what the host entered; the family can still change it.
      if (invited.mode === 'members') {
        setMode('detailed');
        setRows(invited.members.map((member) => newRow(member)));
      } else {
        setMode('quick');
        setTotal(Math.max(1, invited.count));
      }
      return;
    }
    if (rsvp.status === 'declined') setMode('declined');
    else if (rsvp.status === 'confirmed' && rsvp.mode === 'quick') {
      setMode('quick');
      setTotal(Math.max(1, rsvp.totalCount));
    } else {
      setMode('detailed');
      setRows(rsvp.members.map(newRow));
    }
  }, []);

  useEffect(() => {
    let active = true;
    setDone('');
    setImageLoaded(false);
    setErrors({});
    setServerError('');
    setState({ status: 'loading', invite: null, event: null, error: '' });
    publicApi
      .getInvite(inviteToken)
      .then((res) => {
        if (!active) return;
        hydrate(res.invite.rsvp, res.invite.invited);
        setFamilyHeadName(res.invite.familyHeadName);
        setState({ status: 'ready', invite: res.invite, event: res.event, error: '' });
      })
      .catch((err) => {
        if (!active) return;
        const normalized = normalizeError(err);
        setState({
          status: 'error',
          invite: null,
          event: null,
          error: normalized.status === 404 || normalized.status === 400
            ? 'This invitation link is not valid. Please check the link you were sent, or ask the host for a new one.'
            : normalized.message,
        });
      });
    return () => {
      active = false;
    };
  }, [inviteToken, hydrate]);

  if (state.status === 'loading') {
    return (
      <div className="mx-auto max-w-xl p-4" role="status" aria-label="Loading your invitation">
        <Skeleton className="h-72" />
        <Skeleton className="mt-4 h-8 w-2/3" />
        <Skeleton className="mt-3 h-24" />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-md p-6 text-center">
        <h1 className="mt-10 text-3xl">Invitation not found</h1>
        <p className="mt-3 text-stone-700" role="alert">{state.error}</p>
        <button type="button" className="btn btn-primary mt-6" onClick={() => window.location.reload()}>Try again</button>
      </div>
    );
  }

  const colors = { ...DEFAULT_COLORS, ...(event.themeColors || {}) };
  const font = FONT_CSS[event.fontStyle] || FONT_CSS.classic;
  const accentButton = { backgroundColor: colors.primary, color: colors.text };

  const kidsTotal = rows.reduce((sum, r) => sum + (Number(r.kidsCount) || 0), 0);
  const detailedTotal = 1 + rows.length + kidsTotal;
  const liveTotal = mode === 'detailed' ? detailedTotal : mode === 'quick' ? total : 0;

  const updateRow = (key, patch) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const removeRow = (key) => setRows((list) => list.filter((r) => r.key !== key));
  const addRow = () => setRows((list) => (list.length >= MAX_MEMBERS ? list : [...list, newRow()]));

  const submit = async (e) => {
    e.preventDefault();
    setServerError('');
    const next = {};
    if (familyHeadName.trim().length < 2) next.familyHeadName = 'Enter at least two characters.';
    let payload;

    if (mode === 'declined') {
      payload = { rsvpStatus: 'declined' };
    } else if (mode === 'quick') {
      if (total < 1 || total > MAX_TOTAL) next.total = `Enter a number from 1 to ${MAX_TOTAL}.`;
      payload = { headcountOnly: true, totalCount: total };
    } else {
      rows.forEach((r) => {
        if (!r.name.trim()) next[r.key] = 'Enter a name or remove this row.';
      });
      if (detailedTotal > MAX_TOTAL) next.total = `The total cannot be more than ${MAX_TOTAL} guests.`;
      payload = {
        members: rows.map((r) => ({ name: r.name.trim(), relation: r.relation, kidsCount: Number(r.kidsCount) || 0 })),
      };
    }

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      const res = await publicApi.submitRsvp(inviteToken, { ...payload, familyHeadName: familyHeadName.trim() });
      setState((s) => ({ ...s, invite: { ...s.invite, familyHeadName: res.familyHeadName, rsvp: res.rsvp } }));
      setDone(res.message);
      window.setTimeout(() => headingRef.current && headingRef.current.focus(), 50);
    } catch (err) {
      const normalized = normalizeError(err);
      if (['RSVP_LOCKED', 'RSVP_CLOSED'].includes(normalized.code)) {
        setState((s) => ({
          ...s,
          invite: { ...s.invite, canEdit: false, isLocked: normalized.code === 'RSVP_LOCKED', isPastDeadline: normalized.code === 'RSVP_CLOSED' },
        }));
      }
      setServerError(normalized.message);
    } finally {
      setBusy(false);
    }
  };

  const rsvp = invite.rsvp;
  const summaryText =
    rsvp.status === 'declined'
      ? 'You have told us you will not attend.'
      : rsvp.status === 'confirmed'
        ? `You have confirmed ${rsvp.attendingCount} ${rsvp.attendingCount === 1 ? 'guest' : 'guests'}.`
        : 'We have not received your response yet.';

  return (
    <main className="mx-auto max-w-xl pb-12">
      <div className="bg-ivory-200">
        {invite.gifUrl ? (
          <PreviewImage
            src={invite.gifUrl}
            alt={`Wedding invitation for ${invite.familyHeadName}`}
            className={`block h-auto w-full transition-opacity ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
            style={{ minHeight: imageLoaded ? undefined : '16rem' }}
            fetchpriority="high"
            onLoad={() => setImageLoaded(true)}
            onError={() => setImageLoaded(true)}
          />
        ) : (
          <div className="flex h-64 items-center justify-center px-6 text-center" style={{ backgroundColor: colors.primary, color: colors.text, ...font }}>
            <span className="text-3xl">{event.brideName} &amp; {event.groomName}</span>
          </div>
        )}
      </div>

      <div className="px-4">
        <header className="py-6 text-center" style={font}>
          <p className="text-sm uppercase tracking-widest" style={{ color: colors.secondary }}>{event.eventTitle}</p>
          <h1 className="mt-1 text-3xl !text-stone-900" style={font}>{event.brideName} &amp; {event.groomName}</h1>
          <p className="mt-3 text-base text-stone-700">{formatDate(event.eventDate)}{event.eventTime && ` at ${event.eventTime}`}</p>
          <p className="text-base text-stone-700">{event.venue}</p>
          {event.mapUrl && <a className="mt-2 inline-block underline" href={event.mapUrl} target="_blank" rel="noreferrer">View venue map</a>}
          <div className="mx-auto mt-4 h-px w-24" style={{ backgroundColor: colors.accent }} />
        </header>

        {invite.canEdit && <a className="btn btn-primary w-full" href="#rsvp-heading">Confirm your family</a>}
        <section className="card p-5" aria-labelledby="rsvp-heading">
          <h2 id="rsvp-heading" ref={headingRef} tabIndex={-1} className="text-2xl !text-stone-900 outline-none">
            Dear {invite.familyHeadName}
          </h2>
          {invite.invited && (
            <p className="mt-1 text-sm text-stone-700">
              The hosts have invited <strong>{invite.invited.count} {invite.invited.count === 1 ? 'guest' : 'guests'}</strong> from your family
              {invite.invited.mode === 'members' && invite.invited.members.length > 0 && <> (you and {invite.invited.members.map((m) => m.name).join(', ')})</>}.
            </p>
          )}

          {!invite.canEdit ? (
            <div className="mt-3 space-y-3">
              <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {invite.isLocked
                  ? 'The host has locked your RSVP, so it can no longer be changed here. Please contact them if you need to update it.'
                  : 'The RSVP deadline has passed, so answers can no longer be changed here. Please contact the host.'}
              </p>
              <p className="text-stone-700">{summaryText}</p>
              {rsvp.status === 'confirmed' && rsvp.mode === 'detailed' && rsvp.members.length > 0 && (
                <ul className="list-inside list-disc text-sm text-stone-700">
                  {rsvp.members.map((m, i) => <li key={`${m.name}-${i}`}>{m.name} ({relationLabel(m.relation)}{m.kidsCount ? `, ${m.kidsCount} kids` : ''})</li>)}
                </ul>
              )}
            </div>
          ) : done ? (
            <div className="mt-3 space-y-4" role="status">
              <p className="rounded-lg bg-emerald-50 px-3 py-3 text-emerald-900">{done}</p>
              <p className="text-stone-700">{summaryText}</p>
              {event.rsvpDeadline && <p className="text-sm text-stone-500">You can change your answer until {formatDate(event.rsvpDeadline)}.</p>}
              <button type="button" className="btn btn-outline" onClick={() => setDone('')}>Change my answer</button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="mt-3 space-y-5">
              <div>
                <label htmlFor="guest-head-name" className="label">Family head name</label>
                <input id="guest-head-name" className="input" value={familyHeadName} maxLength={120}
                  aria-invalid={Boolean(errors.familyHeadName)} onChange={(event) => setFamilyHeadName(event.target.value)} />
                {errors.familyHeadName && <p role="alert" className="mt-1 text-sm text-red-700">{errors.familyHeadName}</p>}
              </div>
              <p className="text-sm text-stone-600">
                Please let us know who will be joining.
                {event.rsvpDeadline && <> Kindly reply by {formatDate(event.rsvpDeadline)}.</>}
              </p>

              {serverError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{serverError}</div>}

              <fieldset>
                <legend className="label">How would you like to reply?</legend>
                <div className="grid gap-2">
                  {MODES.map((m) => (
                    <label key={m.id} className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm ${mode === m.id ? 'border-maroon-600 bg-maroon-50' : 'border-ivory-300 bg-white'}`}>
                      <input type="radio" name="mode" value={m.id} checked={mode === m.id} onChange={() => { setMode(m.id); setErrors({}); }} className="h-5 w-5 accent-maroon-700" />
                      {m.label}
                    </label>
                  ))}
                </div>
              </fieldset>

              {mode === 'detailed' && (
                <div className="space-y-3">
                  <p className="text-sm text-stone-600">You are counted automatically. Add each person coming with you.</p>
                  {rows.map((r, index) => (
                    <div key={r.key} className="rounded-lg border border-ivory-300 bg-ivory-50 p-3">
                      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_150px]">
                        <div>
                          <label htmlFor={`${r.key}-name`} className="label">Name {index + 1}</label>
                          <input id={`${r.key}-name`} className="input" maxLength={80} value={r.name} onChange={(e) => updateRow(r.key, { name: e.target.value })} aria-invalid={Boolean(errors[r.key])} />
                          {errors[r.key] && <p className="field-error" role="alert">{errors[r.key]}</p>}
                        </div>
                        <div>
                          <label htmlFor={`${r.key}-rel`} className="label">Relation</label>
                          <select id={`${r.key}-rel`} className="input" value={r.relation} onChange={(e) => updateRow(r.key, { relation: e.target.value })}>
                            {RELATIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <span className="label">Kids with them</span>
                          <Stepper id={`${r.key}-kids`} label={`kids with ${r.name || `person ${index + 1}`}`} value={Number(r.kidsCount) || 0} min={0} max={MAX_KIDS} onChange={(n) => updateRow(r.key, { kidsCount: n })} />
                        </div>
                        <button type="button" className="btn btn-ghost btn-sm text-red-700" onClick={() => removeRow(r.key)}>Remove</button>
                      </div>
                    </div>
                  ))}
                  <button type="button" className="btn btn-outline w-full" onClick={addRow} disabled={rows.length >= MAX_MEMBERS}>+ Add a family member</button>
                </div>
              )}

              {mode === 'quick' && (
                <div>
                  <label htmlFor="total" className="label">Total number of guests, including yourself</label>
                  <Stepper id="total" label="total guests" value={total} min={1} max={MAX_TOTAL} onChange={setTotal} />
                </div>
              )}

              {mode === 'declined' && (
                <p className="rounded-lg bg-ivory-50 px-3 py-3 text-sm text-stone-700">
                  We are sorry you cannot make it. You can change your answer later if your plans change.
                </p>
              )}

              {errors.total && <p className="field-error" role="alert">{errors.total}</p>}

              {mode !== 'declined' && (
                <p className="text-center text-sm font-medium text-stone-800" aria-live="polite">
                  Total guests: <span className="text-lg tabular-nums">{liveTotal}</span>
                </p>
              )}

              <button type="submit" className="btn w-full" style={accentButton} disabled={busy}>
                {busy && <Spinner />}
                {mode === 'declined' ? 'Send my reply' : 'Confirm attendance'}
              </button>

              {rsvp.status !== 'pending' && <p className="text-center text-xs text-stone-500">{summaryText} Sending again replaces your previous answer.</p>}
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
