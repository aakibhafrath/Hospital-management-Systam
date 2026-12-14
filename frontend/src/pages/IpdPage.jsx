import { useCallback, useEffect, useState } from 'react';
import { Plus, FileText, ArrowLeftRight, LogOut as DischargeIcon, Eye } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function IpdPage() {
  const [admissions, setAdmissions] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [wards, setWards] = useState([]);
  const [beds, setBeds] = useState([]);
  const [loading, setLoading] = useState(true);

  const [admitOpen, setAdmitOpen] = useState(false);
  const [detailAdm, setDetailAdm] = useState(null);
  const [transferAdm, setTransferAdm] = useState(null);
  const [dischargeAdm, setDischargeAdm] = useState(null);

  const [admitForm, setAdmitForm] = useState({
    patientId: '',
    doctorId: '',
    wardId: '',
    bedId: '',
    admissionType: 'Planned',
    admissionReason: '',
    initialDiagnosis: '',
  });
  const [noteForm, setNoteForm] = useState({ noteType: 'Progress', clinicalNote: '', treatmentGiven: '' });
  const [transferForm, setTransferForm] = useState({ newWardId: '', newBedId: '', reason: '' });
  const [dischargeForm, setDischargeForm] = useState({
    finalDiagnosis: '',
    dischargeSummary: '',
    dischargeInstructions: '',
    treatmentCharges: 250,
    generateBill: true,
  });

  const toast = useToast();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const ipdRes = await api.get('/ipd');
      setAdmissions(ipdRes.data.admissions || []);

      const [patRes, docRes, bedRes] = await Promise.all([
        can('patients', 'read') ? api.get('/patients', { params: { limit: 100 } }).catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
        can('doctors', 'read') ? api.get('/doctors').catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
        can('beds', 'read') ? api.get('/beds/hierarchy').catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
      ]);
      setPatients(patRes.data.patients || []);
      setDoctors(docRes.data.doctors || []);
      setWards(bedRes.data.wards || []);
      setBeds(bedRes.data.beds || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load IPD admissions');
    } finally {
      setLoading(false);
    }
  }, [can, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const availableBeds = beds.filter((b) => b.status === 'Available');

  const handleAdmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/ipd', admitForm);
      toast.success(`Patient admitted (${res.data.admission.admission_code})`);
      setAdmitOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Admission failed');
    }
  };

  const openDetails = async (adm) => {
    try {
      const res = await api.get(`/ipd/${adm.id}`);
      setDetailAdm(res.data);
    } catch {
      toast.error('Failed to load admission details');
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/ipd/${detailAdm.admission.id}/notes`, noteForm);
      toast.success('Progress note added');
      setNoteForm({ noteType: 'Progress', clinicalNote: '', treatmentGiven: '' });
      openDetails(detailAdm.admission);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to add note');
    }
  };

  const handleTransfer = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/ipd/${transferAdm.id}/transfer`, transferForm);
      toast.success('Patient transferred to new bed');
      setTransferAdm(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Transfer failed');
    }
  };

  const handleDischarge = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post(`/ipd/${dischargeAdm.id}/discharge`, dischargeForm);
      toast.success(`Discharged! ${res.data.invoiceNumber ? `Invoice ${res.data.invoiceNumber} generated.` : ''}`);
      setDischargeAdm(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Discharge failed');
    }
  };

  const columns = [
    { key: 'admission_code', header: 'Admission ID', render: (r) => <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">{r.admission_code}</span> },
    { key: 'patient_name', header: 'Patient', render: (r) => <div><p className="font-medium">{r.patient_name}</p><p className="text-xs text-slate-500">{r.patient_code}</p></div> },
    { key: 'doctor_name', header: 'Attending Doctor' },
    { key: 'ward_name', header: 'Ward / Bed', render: (r) => <span>{r.ward_name} • <strong>{r.bed_number}</strong></span> },
    { key: 'admission_date', header: 'Admitted', render: (r) => <span className="text-xs">{String(r.admission_date).slice(0, 16)}</span> },
    { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button onClick={() => openDetails(r)} className="btn-secondary px-2 py-1 text-xs" title="Notes & Summary">
            <Eye className="w-3.5 h-3.5" />
          </button>
          {can('ipd', 'write') && r.status === 'Admitted' && (
            <>
              <button
                onClick={() => {
                  setTransferAdm(r);
                  const b = availableBeds[0];
                  setTransferForm({ newWardId: b?.ward_id || '', newBedId: b?.id || '', reason: '' });
                }}
                className="btn-secondary px-2 py-1 text-xs"
                title="Transfer Bed"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  setDischargeAdm(r);
                  setDischargeForm({
                    finalDiagnosis: r.initial_diagnosis || '',
                    dischargeSummary: 'Clinical condition stabilized; vitals normal.',
                    dischargeInstructions: 'Continue prescribed medications and follow up in 7 days.',
                    treatmentCharges: 250,
                    generateBill: true,
                  });
                }}
                className="btn-teal px-2 py-1 text-xs"
                title="Discharge"
              >
                <DischargeIcon className="w-3.5 h-3.5" />
                Discharge
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">IPD / Inpatient Management</h2>
          <p className="text-sm text-slate-500">Admissions, ward & bed allocation, progress notes, transfers, and discharge summaries</p>
        </div>
        {can('ipd', 'write') && (
          <button
            onClick={() => {
              const firstBed = availableBeds[0];
              setAdmitForm({
                patientId: patients[0]?.id || '',
                doctorId: doctors[0]?.id || '',
                wardId: firstBed?.ward_id || wards[0]?.id || '',
                bedId: firstBed?.id || '',
                admissionType: 'Planned',
                admissionReason: '',
                initialDiagnosis: '',
              });
              setAdmitOpen(true);
            }}
            className="btn-primary"
          >
            <Plus className="w-4 h-4" />
            Admit Patient
          </button>
        )}
      </div>

      {loading ? <LoadingSpinner /> : <DataTable columns={columns} data={admissions} searchPlaceholder="Search admissions, patient, bed..." />}

      {/* Admit Modal */}
      <Modal open={admitOpen} onClose={() => setAdmitOpen(false)} title="Admit Inpatient (IPD)">
        <form onSubmit={handleAdmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Patient *</label>
              <select required value={admitForm.patientId} onChange={(e) => setAdmitForm({ ...admitForm, patientId: e.target.value })} className="input-field">
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.patient_code} — {p.first_name} {p.last_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Attending Doctor *</label>
              <select required value={admitForm.doctorId} onChange={(e) => setAdmitForm({ ...admitForm, doctorId: e.target.value })} className="input-field">
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.full_name} ({d.department_name})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Available Bed *</label>
              <select
                required
                value={admitForm.bedId}
                onChange={(e) => {
                  const chosen = availableBeds.find((b) => String(b.id) === e.target.value);
                  setAdmitForm({ ...admitForm, bedId: e.target.value, wardId: chosen?.ward_id || admitForm.wardId });
                }}
                className="input-field"
              >
                <option value="">Select available bed...</option>
                {availableBeds.map((b) => (
                  <option key={b.id} value={b.id}>{b.bed_number} — {b.ward_name} (${b.daily_rate}/day)</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Admission Type</label>
              <select value={admitForm.admissionType} onChange={(e) => setAdmitForm({ ...admitForm, admissionType: e.target.value })} className="input-field">
                <option>Planned</option>
                <option>Emergency</option>
                <option>Transfer</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Admission Reason *</label>
            <input required value={admitForm.admissionReason} onChange={(e) => setAdmitForm({ ...admitForm, admissionReason: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Initial Diagnosis</label>
            <input value={admitForm.initialDiagnosis} onChange={(e) => setAdmitForm({ ...admitForm, initialDiagnosis: e.target.value })} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdmitOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Confirm Admission</button>
          </div>
        </form>
      </Modal>

      {/* Detail & Progress Notes Modal */}
      <Modal open={Boolean(detailAdm)} onClose={() => setDetailAdm(null)} title={`IPD Chart — ${detailAdm?.admission?.admission_code}`} maxWidth="max-w-3xl">
        {detailAdm && (
          <div className="space-y-5">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4 text-sm grid grid-cols-2 gap-2">
              <p><strong>Patient:</strong> {detailAdm.admission.patient_name}</p>
              <p><strong>Doctor:</strong> {detailAdm.admission.doctor_name}</p>
              <p><strong>Ward / Bed:</strong> {detailAdm.admission.ward_name} ({detailAdm.admission.bed_number})</p>
              <p><strong>Status:</strong> <Badge>{detailAdm.admission.status}</Badge></p>
              <p className="col-span-2"><strong>Diagnosis:</strong> {detailAdm.admission.final_diagnosis || detailAdm.admission.initial_diagnosis}</p>
              {detailAdm.admission.discharge_summary && (
                <p className="col-span-2 text-teal-700 dark:text-teal-300"><strong>Discharge Summary:</strong> {detailAdm.admission.discharge_summary}</p>
              )}
            </div>

            {detailAdm.admission.status === 'Admitted' && can('ipd', 'write') && (
              <form onSubmit={handleAddNote} className="space-y-2 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" /> Add Daily Progress / Treatment Note
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={noteForm.noteType} onChange={(e) => setNoteForm({ ...noteForm, noteType: e.target.value })} className="input-field">
                    <option>Progress</option>
                    <option>Treatment</option>
                    <option>Nursing</option>
                  </select>
                  <input required placeholder="Clinical observation / progress note" value={noteForm.clinicalNote} onChange={(e) => setNoteForm({ ...noteForm, clinicalNote: e.target.value })} className="input-field sm:col-span-2" />
                </div>
                <div className="flex gap-2">
                  <input placeholder="Treatment / medication administered" value={noteForm.treatmentGiven} onChange={(e) => setNoteForm({ ...noteForm, treatmentGiven: e.target.value })} className="input-field flex-1" />
                  <button type="submit" className="btn-primary">Add Note</button>
                </div>
              </form>
            )}

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {detailAdm.notes.map((n) => (
                <div key={n.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
                  <div className="flex justify-between font-semibold">
                    <span>{n.note_type} Note — {n.recorded_by_name}</span>
                    <span className="text-slate-400">{n.created_at}</span>
                  </div>
                  <p className="mt-1 text-slate-700 dark:text-slate-200">{n.clinical_note}</p>
                  {n.treatment_given && <p className="mt-1 text-teal-600">Treatment: {n.treatment_given}</p>}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Transfer Modal */}
      <Modal open={Boolean(transferAdm)} onClose={() => setTransferAdm(null)} title={`Transfer Bed — ${transferAdm?.patient_name}`}>
        <form onSubmit={handleTransfer} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Select Target Available Bed *</label>
            <select
              required
              value={transferForm.newBedId}
              onChange={(e) => {
                const chosen = availableBeds.find((b) => String(b.id) === e.target.value);
                setTransferForm({ ...transferForm, newBedId: e.target.value, newWardId: chosen?.ward_id || '' });
              }}
              className="input-field"
            >
              <option value="">Select available bed...</option>
              {availableBeds.map((b) => (
                <option key={b.id} value={b.id}>{b.bed_number} — {b.ward_name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Transfer Reason</label>
            <input value={transferForm.reason} onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTransferAdm(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Confirm Transfer</button>
          </div>
        </form>
      </Modal>

      {/* Discharge Modal */}
      <Modal open={Boolean(dischargeAdm)} onClose={() => setDischargeAdm(null)} title={`Discharge Patient — ${dischargeAdm?.patient_name}`}>
        <form onSubmit={handleDischarge} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Final Diagnosis *</label>
            <input required value={dischargeForm.finalDiagnosis} onChange={(e) => setDischargeForm({ ...dischargeForm, finalDiagnosis: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Discharge Summary *</label>
            <textarea required rows={3} value={dischargeForm.dischargeSummary} onChange={(e) => setDischargeForm({ ...dischargeForm, dischargeSummary: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Home Care / Follow-Up Instructions</label>
            <textarea rows={2} value={dischargeForm.dischargeInstructions} onChange={(e) => setDischargeForm({ ...dischargeForm, dischargeInstructions: e.target.value })} className="input-field" />
          </div>
          <div className="grid grid-cols-2 gap-4 items-center">
            <div>
              <label className="block text-xs font-medium mb-1">Additional Treatment Charges ($)</label>
              <input type="number" min="0" value={dischargeForm.treatmentCharges} onChange={(e) => setDischargeForm({ ...dischargeForm, treatmentCharges: Number(e.target.value) })} className="input-field" />
            </div>
            <label className="flex items-center gap-2 text-sm font-medium mt-4">
              <input type="checkbox" checked={dischargeForm.generateBill} onChange={(e) => setDischargeForm({ ...dischargeForm, generateBill: e.target.checked })} />
              Auto-generate IPD Final Invoice
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDischargeAdm(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-teal">Discharge & Release Bed</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
