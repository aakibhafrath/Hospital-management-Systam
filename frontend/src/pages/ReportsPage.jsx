import { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, FileText, Download } from 'lucide-react';
import api, { downloadFile } from '../services/api';
import { useToast } from '../context/ToastContext';
import DataTable from '../components/ui/DataTable';
import LoadingSpinner from '../components/ui/LoadingSpinner';

const REPORT_TYPES = [
  { id: 'patient', label: 'Patient Reports' },
  { id: 'doctor', label: 'Doctor Reports' },
  { id: 'appointment', label: 'Appointment Reports' },
  { id: 'opd', label: 'OPD Reports' },
  { id: 'ipd', label: 'IPD Reports' },
  { id: 'pharmacy', label: 'Pharmacy Reports' },
  { id: 'laboratory', label: 'Laboratory Reports' },
  { id: 'income', label: 'Income Reports' },
  { id: 'expense', label: 'Expense Reports' },
  { id: 'staff', label: 'Staff Reports' },
  { id: 'inventory', label: 'Inventory Reports' },
];

export default function ReportsPage() {
  const [reportType, setReportType] = useState('patient');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/reports/${reportType}`, {
        params: { from: from || undefined, to: to || undefined, format: 'json' },
      });
      setReport(res.data);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to generate report');
    } finally {
      setLoading(false);
    }
  }, [reportType, from, to, toast]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExport = async (fmt) => {
    try {
      const qs = new URLSearchParams({ format: fmt });
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      await downloadFile(`/reports/${reportType}?${qs.toString()}`, `${reportType}-report.${fmt}`);
      toast.success(`Exported ${fmt.toUpperCase()} report`);
    } catch {
      toast.error('Export failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Reports & Analytics</h2>
          <p className="text-sm text-slate-500">Live database reports with PDF, Excel (.xlsx), and CSV export</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => handleExport('pdf')} className="btn-danger text-xs">
            <FileText className="w-4 h-4" /> Export PDF
          </button>
          <button onClick={() => handleExport('xlsx')} className="btn-teal text-xs">
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </button>
          <button onClick={() => handleExport('csv')} className="btn-primary text-xs">
            <Download className="w-4 h-4" /> Export CSV
          </button>
        </div>
      </div>

      <div className="card p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-xs font-medium mb-1">Report Module</label>
          <select value={reportType} onChange={(e) => setReportType(e.target.value)} className="input-field min-w-[220px]">
            {REPORT_TYPES.map((rt) => (
              <option key={rt.id} value={rt.id}>{rt.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">From Date</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-field" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">To Date</label>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-field" />
        </div>
        <button onClick={loadReport} className="btn-secondary">Refresh Data</button>
      </div>

      {loading || !report ? (
        <LoadingSpinner />
      ) : (
        <div className="space-y-2">
          <h3 className="text-base font-semibold text-slate-800 dark:text-slate-200">{report.title} ({report.rows.length} rows)</h3>
          <DataTable
            columns={report.columns.map((c) => ({ key: c.key, header: c.header }))}
            data={report.rows}
            searchPlaceholder="Filter report rows..."
          />
        </div>
      )}
    </div>
  );
}
