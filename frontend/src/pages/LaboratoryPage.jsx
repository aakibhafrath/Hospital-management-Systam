import { useCallback, useEffect, useState } from 'react';
import { FlaskConical, Plus, TestTube, FileCheck, Printer, Receipt, CheckSquare } from 'lucide-react';
import api, { openPdfInNewTab } from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function LaboratoryPage() {
  const [tab, setTab] = useState('orders');
  const [orders, setOrders] = useState([]);
  const [tests, setTests] = useState([]);
  const [categories, setCategories] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);

  const [bookOpen, setBookOpen] = useState(false);
  const [bookForm, setBookForm] = useState({ patientId: '', doctorId: '', labTestId: '' });
  const [resultOrder, setResultOrder] = useState(null);
  const [resultForm, setResultForm] = useState({ resultValue: '', resultNotes: '', isAbnormal: false, file: null });
  const [testModal, setTestModal] = useState(false);
  const [testForm, setTestForm] = useState({ name: '', categoryId: '', price: 50, normalRange: '', unit: '', sampleType: 'Blood' });

  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ordRes, catRes, patRes, docRes] = await Promise.all([
        api.get('/laboratory/orders'),
        api.get('/laboratory/catalog').catch(() => ({ data: {} })),
        can('patients', 'read') ? api.get('/patients', { params: { limit: 100 } }).catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
        can('doctors', 'read') ? api.get('/doctors').catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
      ]);
      setOrders(ordRes.data.orders || []);
      setTests(catRes.data.tests || []);
      setCategories(catRes.data.categories || []);
      setPatients(patRes.data.patients || []);
      setDoctors(docRes.data.doctors || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load laboratory data');
    } finally {
      setLoading(false);
    }
  }, [can, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleBook = async (e) => {
    e.preventDefault();
    try {
      await api.post('/laboratory/orders', bookForm);
      toast.success('Lab test booked');
      setBookOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Booking failed');
    }
  };

  const collectSample = async (id) => {
    try {
      const res = await api.patch(`/laboratory/orders/${id}/sample`, {});
      toast.success(`Sample collected (${res.data.sampleId})`);
      loadData();
    } catch {
      toast.error('Sample collection failed');
    }
  };

  const submitResult = async (e) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      fd.append('resultValue', resultForm.resultValue);
      fd.append('resultNotes', resultForm.resultNotes);
      fd.append('isAbnormal', String(resultForm.isAbnormal));
      if (resultForm.file) fd.append('reportFile', resultForm.file);
      await api.post(`/laboratory/orders/${resultOrder.id}/result`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      toast.success('Lab result published');
      setResultOrder(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save result');
    }
  };

  const reviewOrder = async (id) => {
    try {
      await api.patch(`/laboratory/orders/${id}/review`, { reviewNotes: 'Clinically reviewed' });
      toast.success('Lab report signed off by doctor');
      loadData();
    } catch {
      toast.error('Review failed');
    }
  };

  const billOrder = async (id) => {
    try {
      const res = await api.post(`/laboratory/orders/${id}/bill`);
      toast.success(`Lab Invoice ${res.data.invoice.invoice_number} generated`);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Billing failed');
    }
  };

  const createTest = async (e) => {
    e.preventDefault();
    try {
      await api.post('/laboratory/tests', testForm);
      toast.success('Lab test added to catalog');
      setTestModal(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Laboratory & Diagnostics</h2>
          <p className="text-sm text-slate-500">Test booking, sample tracking, result uploads, doctor review & PDF lab reports</p>
        </div>
        {can('laboratory', 'write') && (
          <div className="flex gap-2">
            <button onClick={() => { setTestForm({ name: '', categoryId: categories[0]?.id || '', price: 50, normalRange: '', unit: '', sampleType: 'Blood' }); setTestModal(true); }} className="btn-secondary">
              <Plus className="w-4 h-4" /> Add Test Type
            </button>
            <button onClick={() => { setBookForm({ patientId: patients[0]?.id || '', doctorId: doctors[0]?.id || '', labTestId: tests[0]?.id || '' }); setBookOpen(true); }} className="btn-primary">
              <FlaskConical className="w-4 h-4" /> Book Lab Test
            </button>
          </div>
        )}
      </div>

      <div className="flex gap-2">
        <button onClick={() => setTab('orders')} className={tab === 'orders' ? 'btn-primary' : 'btn-secondary'}>Lab Orders ({orders.length})</button>
        <button onClick={() => setTab('catalog')} className={tab === 'catalog' ? 'btn-primary' : 'btn-secondary'}>Test Catalog ({tests.length})</button>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : tab === 'orders' ? (
        <DataTable
          columns={[
            { key: 'order_code', header: 'Order #', render: (r) => <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">{r.order_code}</span> },
            { key: 'patient_name', header: 'Patient' },
            { key: 'test_name', header: 'Test', render: (r) => <div><p className="font-medium">{r.test_name}</p><p className="text-xs text-slate-500">{r.sample_id ? `Sample: ${r.sample_id}` : r.sample_type}</p></div> },
            { key: 'result_value', header: 'Result', render: (r) => r.result_value ? <span className={r.is_abnormal ? 'font-bold text-rose-600' : 'font-medium'}>{r.result_value} {r.unit}</span> : '-' },
            { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
            {
              key: 'actions',
              header: 'Workflow',
              render: (r) => (
                <div className="flex flex-wrap items-center gap-1">
                  {can('laboratory', 'write') && r.status === 'Ordered' && (
                    <button onClick={() => collectSample(r.id)} className="btn-secondary px-2 py-1 text-xs">
                      <TestTube className="w-3.5 h-3.5" /> Collect
                    </button>
                  )}
                  {can('laboratory', 'write') && ['Sample Collected', 'Processing', 'Ordered'].includes(r.status) && (
                    <button onClick={() => { setResultOrder(r); setResultForm({ resultValue: r.result_value || '', resultNotes: r.result_notes || '', isAbnormal: Boolean(r.is_abnormal), file: null }); }} className="btn-primary px-2 py-1 text-xs">
                      <FileCheck className="w-3.5 h-3.5" /> Result
                    </button>
                  )}
                  {can('laboratory', 'write') && r.status === 'Completed' && (
                    <button onClick={() => reviewOrder(r.id)} className="btn-teal px-2 py-1 text-xs">
                      <CheckSquare className="w-3.5 h-3.5" /> Review
                    </button>
                  )}
                  {can('laboratory', 'write') && !r.billed && (
                    <button onClick={() => billOrder(r.id)} className="btn-secondary px-2 py-1 text-xs">
                      <Receipt className="w-3.5 h-3.5" /> Bill
                    </button>
                  )}
                  <button onClick={() => openPdfInNewTab(`/laboratory/orders/${r.id}/print`)} className="btn-secondary px-2 py-1 text-xs" title="Print PDF">
                    <Printer className="w-3.5 h-3.5" />
                  </button>
                </div>
              ),
            },
          ]}
          data={orders}
          searchPlaceholder="Search lab orders..."
        />
      ) : (
        <DataTable
          columns={[
            { key: 'test_code', header: 'Code' },
            { key: 'name', header: 'Test Name' },
            { key: 'category_name', header: 'Category' },
            { key: 'sample_type', header: 'Sample' },
            { key: 'normal_range', header: 'Reference Range' },
            { key: 'price', header: 'Price', render: (r) => formatMoney(r.price) },
          ]}
          data={tests}
        />
      )}

      <Modal open={bookOpen} onClose={() => setBookOpen(false)} title="Book Laboratory Test">
        <form onSubmit={handleBook} className="space-y-4">
          <select required value={bookForm.patientId} onChange={(e) => setBookForm({ ...bookForm, patientId: e.target.value })} className="input-field">
            {patients.map((p) => <option key={p.id} value={p.id}>{p.patient_code} — {p.first_name} {p.last_name}</option>)}
          </select>
          <select value={bookForm.doctorId} onChange={(e) => setBookForm({ ...bookForm, doctorId: e.target.value })} className="input-field">
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
          </select>
          <select required value={bookForm.labTestId} onChange={(e) => setBookForm({ ...bookForm, labTestId: e.target.value })} className="input-field">
            {tests.map((t) => <option key={t.id} value={t.id}>{t.name} — {formatMoney(t.price)}</option>)}
          </select>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBookOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Create Lab Order</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resultOrder)} onClose={() => setResultOrder(null)} title={`Enter Lab Result — ${resultOrder?.test_name}`}>
        <form onSubmit={submitResult} className="space-y-4">
          <p className="text-xs text-slate-500">Reference Range: {resultOrder?.normal_range || 'N/A'} ({resultOrder?.unit || ''})</p>
          <input required placeholder="Result Value *" value={resultForm.resultValue} onChange={(e) => setResultForm({ ...resultForm, resultValue: e.target.value })} className="input-field" />
          <textarea rows={3} placeholder="Technician Notes / Interpretation" value={resultForm.resultNotes} onChange={(e) => setResultForm({ ...resultForm, resultNotes: e.target.value })} className="input-field" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={resultForm.isAbnormal} onChange={(e) => setResultForm({ ...resultForm, isAbnormal: e.target.checked })} />
            Flag as Abnormal Result
          </label>
          <div>
            <label className="block text-xs font-medium mb-1">Upload Lab Report Attachment (PDF/Image)</label>
            <input type="file" onChange={(e) => setResultForm({ ...resultForm, file: e.target.files?.[0] || null })} className="text-xs" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResultOrder(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save & Notify Doctor</button>
          </div>
        </form>
      </Modal>

      <Modal open={testModal} onClose={() => setTestModal(false)} title="Add Laboratory Test to Catalog">
        <form onSubmit={createTest} className="space-y-3">
          <input required placeholder="Test Name *" value={testForm.name} onChange={(e) => setTestForm({ ...testForm, name: e.target.value })} className="input-field" />
          <select required value={testForm.categoryId} onChange={(e) => setTestForm({ ...testForm, categoryId: e.target.value })} className="input-field">
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input type="number" required placeholder="Price ($)" value={testForm.price} onChange={(e) => setTestForm({ ...testForm, price: e.target.value })} className="input-field" />
            <input placeholder="Sample Type" value={testForm.sampleType} onChange={(e) => setTestForm({ ...testForm, sampleType: e.target.value })} className="input-field" />
            <input placeholder="Normal Range" value={testForm.normalRange} onChange={(e) => setTestForm({ ...testForm, normalRange: e.target.value })} className="input-field" />
            <input placeholder="Unit" value={testForm.unit} onChange={(e) => setTestForm({ ...testForm, unit: e.target.value })} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTestModal(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Add Test</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
