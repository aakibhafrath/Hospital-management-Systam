import { useCallback, useEffect, useState } from 'react';
import { Plus, Stethoscope, Receipt, Trash2 } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function OpdPage() {
  const [visits, setVisits] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [loading, setLoading] = useState(true);

  const [regOpen, setRegOpen] = useState(false);
  const [consultVisit, setConsultVisit] = useState(null);

  const [regForm, setRegForm] = useState({
    patientId: '',
    doctorId: '',
    chiefComplaint: '',
    symptoms: '',
    bp: '120/80',
    temp: '98.6 F',
    hr: '76',
  });

  const [consultForm, setConsultForm] = useState({
    diagnosis: '',
    clinicalNotes: '',
    followUpDate: '',
    prescriptionNotes: '',
    prescriptionItems: [],
  });

  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const vRes = await api.get('/opd');
      setVisits(vRes.data.visits || []);

      const [pRes, dRes, mRes] = await Promise.all([
        can('patients', 'read') ? api.get('/patients', { params: { limit: 100 } }).catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
        can('doctors', 'read') ? api.get('/doctors').catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
        can('pharmacy', 'read') ? api.get('/pharmacy/medicines').catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
      ]);
      setPatients(pRes.data.patients || []);
      setDoctors(dRes.data.doctors || []);
      setMedicines(mRes.data.medicines || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load OPD queue');
    } finally {
      setLoading(false);
    }
  }, [can, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRegister = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/opd', {
        patientId: regForm.patientId,
        doctorId: regForm.doctorId,
        chiefComplaint: regForm.chiefComplaint,
        symptoms: regForm.symptoms,
        vitals: { bp: regForm.bp, temp: regForm.temp, hr: regForm.hr },
      });
      toast.success(`OPD Token #${res.data.visit.token_number} generated (${res.data.visit.visit_code})`);
      setRegOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'OPD registration failed');
    }
  };

  const openConsult = (v) => {
    setConsultVisit(v);
    setConsultForm({
      diagnosis: v.diagnosis || '',
      clinicalNotes: v.clinical_notes || '',
      followUpDate: v.follow_up_date || '',
      prescriptionNotes: '',
      prescriptionItems: [],
    });
  };

  const addRxItem = () => {
    setConsultForm((prev) => ({
      ...prev,
      prescriptionItems: [
        ...prev.prescriptionItems,
        { medicineId: medicines[0]?.id || '', dosage: '1 tablet', frequency: 'BID', durationDays: 5, quantity: 10, instructions: 'After meals' },
      ],
    }));
  };

  const saveConsultation = async (e) => {
    e.preventDefault();
    try {
      const res = await api.put(`/opd/${consultVisit.id}/consultation`, {
        diagnosis: consultForm.diagnosis,
        clinicalNotes: consultForm.clinicalNotes,
        followUpDate: consultForm.followUpDate || null,
        status: 'Completed',
        prescriptionNotes: consultForm.prescriptionNotes,
        prescriptionItems: consultForm.prescriptionItems,
      });
      toast.success(
        res.data.prescriptionCode
          ? `Consultation saved & Rx ${res.data.prescriptionCode} sent to Pharmacy`
          : 'Consultation saved'
      );
      setConsultVisit(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save consultation');
    }
  };

  const generateBill = async (v) => {
    try {
      const res = await api.post(`/opd/${v.id}/bill`);
      toast.success(`OPD Invoice ${res.data.invoice.invoice_number} created`);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Billing failed');
    }
  };

  const columns = [
    { key: 'token_number', header: 'Token', render: (r) => <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-sky-100 dark:bg-sky-900 text-sky-800 dark:text-sky-200 font-bold text-xs">#{r.token_number}</span> },
    { key: 'visit_code', header: 'Visit Code', render: (r) => <span className="font-mono text-xs">{r.visit_code}</span> },
    { key: 'visit_date', header: 'Date' },
    { key: 'patient_name', header: 'Patient', render: (r) => <div><p className="font-medium">{r.patient_name}</p><p className="text-xs text-slate-500">{r.chief_complaint}</p></div> },
    { key: 'doctor_name', header: 'Doctor', render: (r) => <span>{r.doctor_name} <span className="text-xs text-slate-400">({r.department_name})</span></span> },
    { key: 'diagnosis', header: 'Diagnosis', render: (r) => <span className="text-xs">{r.diagnosis || 'Awaiting doctor'}</span> },
    { key: 'consultation_fee', header: 'Fee', render: (r) => formatMoney(r.consultation_fee) },
    { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          {can('opd', 'write') && (
            <>
              <button onClick={() => openConsult(r)} className="btn-primary px-2.5 py-1 text-xs">
                <Stethoscope className="w-3.5 h-3.5" />
                Consult
              </button>
              {!r.billed && (
                <button onClick={() => generateBill(r)} className="btn-teal px-2.5 py-1 text-xs">
                  <Receipt className="w-3.5 h-3.5" />
                  Bill
                </button>
              )}
              {r.billed ? <Badge variant="green">Billed</Badge> : null}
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
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">OPD Queue & Consultations</h2>
          <p className="text-sm text-slate-500">Outpatient token generation, triage vitals, diagnosis, prescriptions & billing</p>
        </div>
        {can('opd', 'write') && (
          <button
            onClick={() => {
              setRegForm({ ...regForm, patientId: patients[0]?.id || '', doctorId: doctors[0]?.id || '' });
              setRegOpen(true);
            }}
            className="btn-primary"
          >
            <Plus className="w-4 h-4" />
            New OPD Registration
          </button>
        )}
      </div>

      {loading ? <LoadingSpinner /> : <DataTable columns={columns} data={visits} searchPlaceholder="Search OPD tokens, patient, diagnosis..." />}

      <Modal open={regOpen} onClose={() => setRegOpen(false)} title="Register OPD Walk-in / Queue Token">
        <form onSubmit={handleRegister} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Patient *</label>
              <select required value={regForm.patientId} onChange={(e) => setRegForm({ ...regForm, patientId: e.target.value })} className="input-field">
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.patient_code} — {p.first_name} {p.last_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Consulting Doctor *</label>
              <select required value={regForm.doctorId} onChange={(e) => setRegForm({ ...regForm, doctorId: e.target.value })} className="input-field">
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.full_name} ({d.department_name})</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">BP (mmHg)</label>
              <input value={regForm.bp} onChange={(e) => setRegForm({ ...regForm, bp: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Temp</label>
              <input value={regForm.temp} onChange={(e) => setRegForm({ ...regForm, temp: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Pulse (bpm)</label>
              <input value={regForm.hr} onChange={(e) => setRegForm({ ...regForm, hr: e.target.value })} className="input-field" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Chief Complaint</label>
            <input value={regForm.chiefComplaint} onChange={(e) => setRegForm({ ...regForm, chiefComplaint: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Symptoms</label>
            <textarea rows={2} value={regForm.symptoms} onChange={(e) => setRegForm({ ...regForm, symptoms: e.target.value })} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRegOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Generate OPD Token</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(consultVisit)} onClose={() => setConsultVisit(null)} title={`Consultation — ${consultVisit?.patient_name} (Token #${consultVisit?.token_number})`} maxWidth="max-w-3xl">
        <form onSubmit={saveConsultation} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Clinical Diagnosis *</label>
            <input required value={consultForm.diagnosis} onChange={(e) => setConsultForm({ ...consultForm, diagnosis: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Clinical Notes & Treatment Plan</label>
            <textarea rows={3} value={consultForm.clinicalNotes} onChange={(e) => setConsultForm({ ...consultForm, clinicalNotes: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Follow-Up Date</label>
            <input type="date" value={consultForm.followUpDate} onChange={(e) => setConsultForm({ ...consultForm, followUpDate: e.target.value })} className="input-field max-w-xs" />
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-semibold">Prescription (Auto-queued in Pharmacy)</h4>
              <button type="button" onClick={addRxItem} className="btn-secondary text-xs">
                <Plus className="w-3.5 h-3.5" /> Add Medicine
              </button>
            </div>
            <div className="space-y-2">
              {consultForm.prescriptionItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={it.medicineId}
                    onChange={(e) => {
                      const copy = [...consultForm.prescriptionItems];
                      copy[idx].medicineId = Number(e.target.value);
                      setConsultForm({ ...consultForm, prescriptionItems: copy });
                    }}
                    className="input-field col-span-4 text-xs"
                  >
                    {medicines.map((m) => (
                      <option key={m.id} value={m.id}>{m.name} ({m.stock_quantity} left)</option>
                    ))}
                  </select>
                  <input
                    placeholder="Dosage"
                    value={it.dosage}
                    onChange={(e) => {
                      const copy = [...consultForm.prescriptionItems];
                      copy[idx].dosage = e.target.value;
                      setConsultForm({ ...consultForm, prescriptionItems: copy });
                    }}
                    className="input-field col-span-2 text-xs"
                  />
                  <input
                    placeholder="Freq"
                    value={it.frequency}
                    onChange={(e) => {
                      const copy = [...consultForm.prescriptionItems];
                      copy[idx].frequency = e.target.value;
                      setConsultForm({ ...consultForm, prescriptionItems: copy });
                    }}
                    className="input-field col-span-2 text-xs"
                  />
                  <input
                    type="number"
                    placeholder="Qty"
                    value={it.quantity}
                    onChange={(e) => {
                      const copy = [...consultForm.prescriptionItems];
                      copy[idx].quantity = Number(e.target.value);
                      setConsultForm({ ...consultForm, prescriptionItems: copy });
                    }}
                    className="input-field col-span-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setConsultForm({
                        ...consultForm,
                        prescriptionItems: consultForm.prescriptionItems.filter((_, i) => i !== idx),
                      })
                    }
                    className="col-span-2 text-rose-600 flex justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setConsultVisit(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Complete Consultation</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
