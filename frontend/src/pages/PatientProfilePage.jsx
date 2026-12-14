import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Upload, Download, FileText, HeartPulse, Pill, FlaskConical, Receipt } from 'lucide-react';
import api, { downloadFile } from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function PatientProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('visits');
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState('Medical Report');
  const [docFile, setDocFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/patients/${id}`);
      setProfile(res.data);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load patient profile');
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!docFile) return toast.error('Select a file first');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', docFile);
      fd.append('title', docTitle || docFile.name);
      fd.append('documentType', docType);
      await api.post(`/patients/${id}/documents`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      toast.success('Document uploaded');
      setDocTitle('');
      setDocFile(null);
      loadProfile();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  if (loading) return <LoadingSpinner />;
  if (!profile) return null;

  const { patient, opdVisits, ipdAdmissions, appointments, prescriptions, labOrders, invoices, documents } = profile;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <button onClick={() => navigate('/patients')} className="btn-secondary">
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
            {patient.first_name} {patient.last_name}{' '}
            <span className="text-sm font-mono text-sky-600">({patient.patient_code})</span>
          </h2>
          <p className="text-sm text-slate-500">
            {patient.gender} • DOB: {patient.date_of_birth} • Blood Group: {patient.blood_group || 'N/A'} • Phone: {patient.phone}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="card p-5 space-y-3 text-sm">
          <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-rose-500" />
            Clinical Summary
          </h3>
          <div>
            <span className="text-xs text-slate-400 uppercase">Allergies</span>
            <p className="font-medium text-rose-600 dark:text-rose-400">{patient.allergies || 'None recorded'}</p>
          </div>
          <div>
            <span className="text-xs text-slate-400 uppercase">Chronic Conditions</span>
            <p>{patient.chronic_conditions || 'None'}</p>
          </div>
          <div>
            <span className="text-xs text-slate-400 uppercase">Medical History</span>
            <p className="text-slate-600 dark:text-slate-300">{patient.medical_history || 'No history notes'}</p>
          </div>
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
            <p><strong>Address:</strong> {patient.address || '-'}, {patient.city || ''}</p>
            <p><strong>Emergency Contact:</strong> {patient.emergency_contact_name || '-'} ({patient.emergency_contact_phone || '-'})</p>
            <p><strong>Insurance:</strong> {patient.insurance_provider || '-'} ({patient.insurance_policy_number || '-'})</p>
            <p><strong>National ID:</strong> {patient.national_id || '-'}</p>
          </div>
        </div>

        <div className="card p-5 lg:col-span-2">
          <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 mb-4">
            {[
              { id: 'visits', label: `OPD & Visits (${opdVisits.length})`, icon: FileText },
              { id: 'ipd', label: `IPD Admissions (${ipdAdmissions.length})`, icon: HeartPulse },
              { id: 'rx', label: `Prescriptions (${prescriptions.length})`, icon: Pill },
              { id: 'labs', label: `Lab Orders (${labOrders.length})`, icon: FlaskConical },
              { id: 'bills', label: `Invoices (${invoices.length})`, icon: Receipt },
              { id: 'docs', label: `Documents (${documents.length})`, icon: Upload },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === t.id
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'visits' && (
            <div className="space-y-3">
              {opdVisits.length === 0 && appointments.length === 0 && (
                <p className="text-sm text-slate-500">No visits recorded yet.</p>
              )}
              {opdVisits.map((v) => (
                <div key={v.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-sm">
                  <div className="flex justify-between">
                    <span className="font-semibold">{v.visit_code} — {v.department_name}</span>
                    <Badge>{v.status}</Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">Date: {v.visit_date} • Doctor: {v.doctor_name}</p>
                  <p className="mt-1"><strong>Diagnosis:</strong> {v.diagnosis || 'Pending'}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{v.clinical_notes}</p>
                </div>
              ))}
            </div>
          )}

          {tab === 'ipd' && (
            <div className="space-y-3">
              {ipdAdmissions.length === 0 ? (
                <p className="text-sm text-slate-500">No inpatient admissions.</p>
              ) : (
                ipdAdmissions.map((a) => (
                  <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-sm">
                    <div className="flex justify-between">
                      <span className="font-semibold">{a.admission_code} — {a.ward_name} ({a.bed_number})</span>
                      <Badge>{a.status}</Badge>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">Admitted: {a.admission_date} • Doctor: {a.doctor_name}</p>
                    <p className="mt-1"><strong>Diagnosis:</strong> {a.final_diagnosis || a.initial_diagnosis}</p>
                    {a.discharge_summary && <p className="text-xs text-slate-500 mt-1">{a.discharge_summary}</p>}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'rx' && (
            <div className="space-y-3">
              {prescriptions.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-sm flex justify-between items-center">
                  <div>
                    <p className="font-semibold">{r.prescription_code}</p>
                    <p className="text-xs text-slate-500">By {r.doctor_name} • {r.notes || 'No notes'}</p>
                  </div>
                  <Badge>{r.status}</Badge>
                </div>
              ))}
              {prescriptions.length === 0 && <p className="text-sm text-slate-500">No prescriptions.</p>}
            </div>
          )}

          {tab === 'labs' && (
            <div className="space-y-3">
              {labOrders.map((l) => (
                <div key={l.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-sm flex justify-between items-center">
                  <div>
                    <p className="font-semibold">{l.test_name} ({l.order_code})</p>
                    <p className="text-xs text-slate-500">Result: {l.result_value || 'Pending'} {l.unit || ''} (Ref: {l.normal_range || 'N/A'})</p>
                  </div>
                  <Badge>{l.status}</Badge>
                </div>
              ))}
              {labOrders.length === 0 && <p className="text-sm text-slate-500">No lab orders.</p>}
            </div>
          )}

          {tab === 'bills' && (
            <div className="space-y-3">
              {invoices.map((inv) => (
                <div key={inv.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-sm flex justify-between items-center">
                  <div>
                    <p className="font-semibold">{inv.invoice_number} ({inv.billing_type})</p>
                    <p className="text-xs text-slate-500">Total: {formatMoney(inv.total_amount)} • Due: {formatMoney(inv.balance_due)}</p>
                  </div>
                  <Badge>{inv.status}</Badge>
                </div>
              ))}
              {invoices.length === 0 && <p className="text-sm text-slate-500">No invoices.</p>}
            </div>
          )}

          {tab === 'docs' && (
            <div className="space-y-4">
              {can('patients', 'write') && (
                <form onSubmit={handleUpload} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl">
                  <div>
                    <label className="block text-xs font-medium mb-1">Title</label>
                    <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Discharge Scan / ID" className="input-field" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Type</label>
                    <select value={docType} onChange={(e) => setDocType(e.target.value)} className="input-field">
                      <option>Medical Report</option>
                      <option>Lab Imaging</option>
                      <option>Insurance Card</option>
                      <option>Consent Form</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">File</label>
                    <input type="file" onChange={(e) => setDocFile(e.target.files?.[0] || null)} className="text-xs w-full" />
                  </div>
                  <button type="submit" disabled={uploading} className="btn-primary">
                    <Upload className="w-4 h-4" />
                    {uploading ? 'Uploading...' : 'Upload'}
                  </button>
                </form>
              )}

              <div className="space-y-2">
                {documents.map((d) => (
                  <div key={d.id} className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-sm">
                    <div>
                      <p className="font-medium">{d.title}</p>
                      <p className="text-xs text-slate-500">{d.document_type} • {d.file_name}</p>
                    </div>
                    <button
                      onClick={() => downloadFile(`/patients/${id}/documents/${d.id}/download`, d.file_name)}
                      className="btn-secondary text-xs"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>
                ))}
                {documents.length === 0 && <p className="text-sm text-slate-500">No documents uploaded.</p>}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
