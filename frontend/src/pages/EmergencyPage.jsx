import { useCallback, useEffect, useState } from 'react';
import { Siren, Plus, Edit } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

const TRIAGE_LEVELS = [
  'Level 1 - Resuscitation',
  'Level 2 - Emergent',
  'Level 3 - Urgent',
  'Level 4 - Less Urgent',
  'Level 5 - Non-Urgent',
];

export default function EmergencyPage() {
  const [cases, setCases] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [beds, setBeds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [regOpen, setRegOpen] = useState(false);
  const [editCase, setEditCase] = useState(null);

  const [form, setForm] = useState({
    patientId: '',
    tempPatientName: '',
    tempPatientPhone: '',
    triageLevel: 'Level 2 - Emergent',
    chiefComplaint: '',
    assignedDoctorId: '',
    bedId: '',
    treatmentRecord: '',
    bp: '130/85',
    hr: '95',
    spo2: '97%',
  });

  const toast = useToast();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [erRes, patRes, docRes, bedRes] = await Promise.all([
        api.get('/emergency'),
        api.get('/patients', { params: { limit: 100 } }),
        api.get('/doctors'),
        api.get('/beds/hierarchy'),
      ]);
      setCases(erRes.data.cases || []);
      setPatients(patRes.data.patients || []);
      setDoctors(docRes.data.doctors || []);
      setBeds((bedRes.data.beds || []).filter((b) => b.status === 'Available'));
    } catch {
      toast.error('Failed to load emergency cases');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRegister = async (e) => {
    e.preventDefault();
    try {
      await api.post('/emergency', {
        patientId: form.patientId || null,
        tempPatientName: form.patientId ? null : form.tempPatientName,
        tempPatientPhone: form.patientId ? null : form.tempPatientPhone,
        triageLevel: form.triageLevel,
        chiefComplaint: form.chiefComplaint,
        assignedDoctorId: form.assignedDoctorId || null,
        bedId: form.bedId || null,
        treatmentRecord: form.treatmentRecord,
        vitals: { bp: form.bp, hr: form.hr, spo2: form.spo2 },
      });
      toast.success('Emergency case triaged & doctor notified');
      setRegOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Emergency registration failed');
    }
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/emergency/${editCase.id}`, {
        triageLevel: editCase.triage_level,
        assignedDoctorId: editCase.assigned_doctor_id || null,
        disposition: editCase.disposition,
        treatmentRecord: editCase.treatment_record,
      });
      toast.success('Emergency treatment record updated');
      setEditCase(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Update failed');
    }
  };

  const columns = [
    { key: 'emergency_code', header: 'ER Code', render: (r) => <span className="font-mono text-xs font-bold text-rose-600">{r.emergency_code}</span> },
    { key: 'triage_level', header: 'Triage Priority', render: (r) => <Badge variant={r.priority_score <= 2 ? 'red' : r.priority_score === 3 ? 'amber' : 'blue'}>{r.triage_level}</Badge> },
    { key: 'patient_name', header: 'Patient', render: (r) => <div><p className="font-medium">{r.patient_name}</p><p className="text-xs text-slate-500">{r.chief_complaint}</p></div> },
    { key: 'doctor_name', header: 'Assigned Doctor', render: (r) => r.doctor_name || 'Unassigned' },
    { key: 'bed_number', header: 'ER Bay / Bed', render: (r) => r.bed_number || '-' },
    { key: 'disposition', header: 'Disposition', render: (r) => <Badge>{r.disposition}</Badge> },
    { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        can('emergency', 'write') && (
          <button onClick={() => setEditCase({ ...r })} className="btn-secondary px-2.5 py-1 text-xs">
            <Edit className="w-3.5 h-3.5" /> Update
          </button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Siren className="w-6 h-6 text-rose-600" />
            Emergency & Triage Center
          </h2>
          <p className="text-sm text-slate-500">Rapid triage registration, priority scoring, ER bay allocation & acute treatment</p>
        </div>
        {can('emergency', 'write') && (
          <button
            onClick={() => {
              setForm({
                patientId: '',
                tempPatientName: '',
                tempPatientPhone: '',
                triageLevel: 'Level 2 - Emergent',
                chiefComplaint: '',
                assignedDoctorId: doctors[0]?.id || '',
                bedId: beds[0]?.id || '',
                treatmentRecord: '',
                bp: '130/85',
                hr: '95',
                spo2: '97%',
              });
              setRegOpen(true);
            }}
            className="btn-danger"
          >
            <Plus className="w-4 h-4" />
            Register Emergency Case
          </button>
        )}
      </div>

      {loading ? <LoadingSpinner /> : <DataTable columns={columns} data={cases} searchPlaceholder="Search ER code, patient, complaint..." />}

      <Modal open={regOpen} onClose={() => setRegOpen(false)} title="Emergency Patient Triage Registration">
        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Registered Patient (or leave blank for Walk-in / Unknown)</label>
            <select value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} className="input-field">
              <option value="">-- Walk-in / Unregistered Emergency Patient --</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>{p.patient_code} — {p.first_name} {p.last_name}</option>
              ))}
            </select>
          </div>
          {!form.patientId && (
            <div className="grid grid-cols-2 gap-3">
              <input required placeholder="Walk-in Patient Name *" value={form.tempPatientName} onChange={(e) => setForm({ ...form, tempPatientName: e.target.value })} className="input-field" />
              <input placeholder="Contact Phone" value={form.tempPatientPhone} onChange={(e) => setForm({ ...form, tempPatientPhone: e.target.value })} className="input-field" />
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Triage Level *</label>
              <select value={form.triageLevel} onChange={(e) => setForm({ ...form, triageLevel: e.target.value })} className="input-field">
                {TRIAGE_LEVELS.map((l) => <option key={l}>{l}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Assign ER Doctor</label>
              <select value={form.assignedDoctorId} onChange={(e) => setForm({ ...form, assignedDoctorId: e.target.value })} className="input-field">
                <option value="">Unassigned</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Assign Available Bed / Trauma Bay</label>
            <select value={form.bedId} onChange={(e) => setForm({ ...form, bedId: e.target.value })} className="input-field">
              <option value="">No bed assigned yet</option>
              {beds.map((b) => <option key={b.id} value={b.id}>{b.bed_number} — {b.ward_name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Chief Complaint *</label>
            <input required value={form.chiefComplaint} onChange={(e) => setForm({ ...form, chiefComplaint: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Initial Treatment / Stabilization</label>
            <textarea rows={2} value={form.treatmentRecord} onChange={(e) => setForm({ ...form, treatmentRecord: e.target.value })} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRegOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-danger">Admit to Triage</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editCase)} onClose={() => setEditCase(null)} title={`Update ER Case — ${editCase?.emergency_code}`}>
        {editCase && (
          <form onSubmit={handleUpdate} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Triage Level</label>
                <select value={editCase.triage_level} onChange={(e) => setEditCase({ ...editCase, triage_level: e.target.value })} className="input-field">
                  {TRIAGE_LEVELS.map((l) => <option key={l}>{l}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Disposition</label>
                <select value={editCase.disposition} onChange={(e) => setEditCase({ ...editCase, disposition: e.target.value })} className="input-field">
                  <option>Under Treatment</option>
                  <option>Admitted to IPD</option>
                  <option>Discharged</option>
                  <option>Transferred</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Treatment Record</label>
              <textarea rows={3} value={editCase.treatment_record || ''} onChange={(e) => setEditCase({ ...editCase, treatment_record: e.target.value })} className="input-field" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditCase(null)} className="btn-secondary">Cancel</button>
              <button type="submit" className="btn-primary">Save Update</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
