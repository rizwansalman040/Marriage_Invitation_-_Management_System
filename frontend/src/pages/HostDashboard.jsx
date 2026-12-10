import { useCallback, useEffect, useState } from 'react';
import { hostApi } from '../api/endpoints';
import { getErrorMessage } from '../api/axios';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import useDocumentTitle from '../hooks/useDocumentTitle';
import SummaryBanner from '../components/host/SummaryBanner';
import GuestList from '../components/host/GuestList';
import CreateFamily from '../components/host/CreateFamily';
import TemplateStudio from '../components/host/TemplateStudio';
import SharedMedia from '../components/host/SharedMedia';
import ExcelConnection from '../components/host/ExcelConnection';

const TABS = [
  { id: 'guests', label: 'Guest list' },
  { id: 'create', label: 'Create family card' },
  { id: 'templates', label: 'Template studio' },
  { id: 'media', label: 'Shared media' },
  { id: 'excel', label: 'Excel connection' },
];

export default function HostDashboard() {
  useDocumentTitle('Dashboard');
  const { user } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState('guests');
  const [templates, setTemplates] = useState([]);
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [preferredTemplate, setPreferredTemplate] = useState('');

  const loadTemplates = useCallback(async () => {
    try {
      const res = await hostApi.listTemplates({ limit: 50 });
      setTemplates(res.templates);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  }, [toast]);

  const loadSummary = useCallback(async () => {
    try {
      const res = await hostApi.getSummary();
      setSummary(res.summary);
      setSummaryError('');
    } catch (err) {
      setSummaryError(getErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    loadTemplates();
    loadSummary();
  }, [loadTemplates, loadSummary]);

  /** Called by child panels after something changed on the server. */
  const handleChanged = useCallback(
    ({ summaryOnly = false } = {}) => {
      loadSummary();
      if (!summaryOnly) {
        loadTemplates();
        setRefreshKey((k) => k + 1);
      }
    },
    [loadSummary, loadTemplates]
  );

  const handleExport = async () => {
    setExporting(true);
    try {
      await hostApi.downloadGuestList();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="page">
      <h1 className="text-3xl">Welcome, {user.name}</h1>
      <p className="mt-1 text-sm text-stone-600">Design your cards, send personal links, and watch the guest list fill up.</p>

      <div className="mt-6">
        <SummaryBanner summary={summary} error={summaryError} onExport={handleExport} exporting={exporting} />
      </div>

      <div role="tablist" aria-label="Dashboard sections" className="mt-8 flex flex-wrap gap-2 border-b border-ivory-300">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`-mb-px rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-medium ${
              tab === t.id ? 'border-maroon-700 bg-white text-maroon-800' : 'border-transparent text-stone-600 hover:text-maroon-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="mt-6">
        {tab === 'guests' && (
          <GuestList templates={templates} refreshKey={refreshKey} onChanged={handleChanged} onGoToCreate={() => setTab('create')} />
        )}
        {tab === 'create' && (
          <CreateFamily templates={templates} initialTemplateId={preferredTemplate}
            onCreated={() => handleChanged({ summaryOnly: true })} onGoToTemplates={() => setTab('templates')}
            onOpenExcel={() => setTab('excel')} />
        )}
        {tab === 'templates' && <TemplateStudio templates={templates} onChanged={handleChanged} onCreateFamily={(template) => {
          setTemplates((current) => current.some((item) => item._id === template._id) ? current : [template, ...current]);
          setPreferredTemplate(template._id);
          setTab('create');
        }} />}
        {tab === 'media' && <SharedMedia api={hostApi} />}
        {tab === 'excel' && <ExcelConnection />}
      </div>
    </div>
  );
}
