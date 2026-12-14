import Spinner from '../ui/Spinner';

function Stat({ label, value, tone }) {
  return (
    <div className={`rounded-xl border px-4 py-3 ${tone}`}>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs font-medium uppercase tracking-wide opacity-80">{label}</div>
    </div>
  );
}

/** Live totals at the top of the host dashboard, plus the CSV export button. */
export default function SummaryBanner({ summary, error, onExport, exporting }) {
  const s = summary || {};
  const show = (value) => (summary ? value : '–');

  return (
    <section aria-label="Guest summary" className="card p-4 sm:p-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Families" value={show(s.totalFamilies)} tone="border-maroon-200 bg-maroon-50 text-maroon-900" />
        <Stat label="Responded" value={show(s.responded)} tone="border-emerald-200 bg-emerald-50 text-emerald-900" />
        <Stat label="Pending" value={show(s.pending)} tone="border-amber-200 bg-amber-50 text-amber-900" />
        <Stat label="Guests invited" value={show(s.totalInvitedGuests)} tone="border-stone-300 bg-white text-stone-900" />
        <Stat label="Guests confirmed" value={show(s.totalConfirmedGuests)} tone="border-gold-300 bg-gold-50 text-gold-700" />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p role={error ? 'alert' : undefined} className={`text-xs ${error ? 'text-red-700' : 'text-stone-600'}`}>
          {error ? error : `Updates automatically. Invited is the list you entered; confirmed is what families replied (head, members and kids).${s.familiesWithoutInvitedCount ? ` ${s.familiesWithoutInvitedCount} older ${s.familiesWithoutInvitedCount === 1 ? 'family has' : 'families have'} no invited count yet.` : ''}`}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onExport('families')} disabled={exporting}>
            {exporting && <Spinner />}
            Download by family (CSV)
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => onExport('flat')} disabled={exporting}>
            Download flat table (CSV)
          </button>
        </div>
      </div>
    </section>
  );
}
