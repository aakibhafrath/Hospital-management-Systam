import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Eye, Edit, Archive, Trash2, RotateCcw } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

const EMPTY_FORM = {
  firstName: '',
  lastName: '',
  dateOfBirth: '',
  gender: 'Male',
  bloodGroup: 'O+',
  phone: '',
  email: '',
  address: '',
  city: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  emergencyContactRelation: '',
  insuranceProvider: '',
  insurancePolicyNumber: '',
  nationalId: '',
  allergies: '',
  chronicConditions: '',
  medicalHistory: '',
};

export default function PatientsPage() {
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('active');
  const [genderFilter, setGenderFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const toast = useToast();
  const { can } = useAuth();
  const navigate = useNavigate();

  const loadPatients = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/patients', {
        params: { status: statusFilter, gender: genderFilter || undefined, limit: 100 },
      });
      setPatients(res.data.patients || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load patients');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, genderFilter, toast]);

  useEffect(() => {
    loadPatients();
  }, [loadPatients]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (p) => {
    setEditing(p);
    setForm({
      firstName: p.first_name || '',
      lastName: p.last_name || '',
      dateOfBirth: p.date_of_birth || '',
      gender: p.gender || 'Male',
      bloodGroup: p.blood_group || 'O+',
      phone: p.phone || '',
      email: p.email || '',
      address: p.address || '',
      city: p.city || '',
      emergencyContactName: p.emergency_contact_name || '',
      emergencyContactPhone: p.emergency_contact_phone || '',
      emergencyContactRelation: p.emergency_contact_relation || '',
      insuranceProvider: p.insurance_provider || '',
      insurancePolicyNumber: p.insurance_policy_number || '',
      nationalId: p.national_id || '',
      allergies: p.allergies || '',
      chronicConditions: p.chronic_conditions || '',
      medicalHistory: p.medical_history || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/patients/${editing.id}`, form);
        toast.success('Patient record updated');
      } else {
        const res = await api.post('/patients', form);
        toast.success(`Patient registered (${res.data.patient.patient_code})`);
      }
      setModalOpen(false);
      loadPatients();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save patient');
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = async (p) => {
    try {
      await api.patch(`/patients/${p.id}/archive`);
      toast.success(p.status === 'archived' ? 'Patient restored' : 'Patient archived');
      loadPatients();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Action failed');
    }
  };

  const handleDelete = async (p) => {
    if (!window.confirm(`Permanently delete patient ${p.first_name} ${p.last_name} (${p.patient_code})?`)) return;
    try {
      await api.delete(`/patients/${p.id}`);
      toast.success('Patient record deleted');
      loadPatients();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Delete failed');
    }
  };

  const columns = [
    { key: 'patient_code', header: 'Patient ID', render: (r) => <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">{r.patient_code}</span> },
    {
      key: 'name',
      header: 'Patient Name',
      accessor: (r) => `${r.first_name} ${r.last_name}`,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-white">{r.first_name} {r.last_name}</p>
          <p className="text-xs text-slate-500">{r.email || 'No email'}</p>
        </div>
      ),
    },
    { key: 'gender', header: 'Gender / DOB', render: (r) => <span>{r.gender} • {r.date_of_birth}</span> },
    { key: 'blood_group', header: 'Blood', render: (r) => <Badge variant="teal">{r.blood_group || 'N/A'}</Badge> },
    { key: 'phone', header: 'Phone' },
    { key: 'allergies', header: 'Allergies', render: (r) => <span className="text-xs text-rose-600 dark:text-rose-400">{r.allergies || 'None'}</span> },
    { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button onClick={() => navigate(`/patients/${r.id}`)} className="btn-secondary px-2 py-1 text-xs" title="View Profile">
            <Eye className="w-3.5 h-3.5" />
          </button>
          {can('patients', 'write') && (
            <>
              <button onClick={() => openEdit(r)} className="btn-secondary px-2 py-1 text-xs" title="Edit">
                <Edit className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => toggleArchive(r)} className="btn-secondary px-2 py-1 text-xs" title={r.status === 'archived' ? 'Restore' : 'Archive'}>
                {r.status === 'archived' ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
              </button>
              <button onClick={() => handleDelete(r)} className="btn-danger px-2 py-1 text-xs" title="Delete">
                <Trash2 className="w-3.5 h-3.5" />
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
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Patient Management & EHR</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Register patients, manage medical histories, allergies, and clinical documents
          </p>
        </div>
        {can('patients', 'write') && (
          <button onClick={openCreate} className="btn-primary">
            <Plus className="w-4 h-4" />
            Register Patient
          </button>
        )}
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : (
        <DataTable
          columns={columns}
          data={patients}
          searchPlaceholder="Search by patient ID, name, phone, email..."
          filters={
            <>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-field w-auto">
                <option value="active">Active Patients</option>
                <option value="archived">Archived</option>
                <option value="all">All Statuses</option>
              </select>
              <select value={genderFilter} onChange={(e) => setGenderFilter(e.target.value)} className="input-field w-auto">
                <option value="">All Genders</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </>
          }
        />
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit Patient ${editing.patient_code}` : 'Register New Patient'} maxWidth="max-w-3xl">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">First Name *</label>
              <input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Last Name *</label>
              <input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Date of Birth *</label>
              <input type="date" required value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Gender *</label>
              <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="input-field">
                <option>Male</option>
                <option>Female</option>
                <option>Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Blood Group</label>
              <select value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })} className="input-field">
                {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bg) => (
                  <option key={bg}>{bg}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone *</label>
              <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">National ID / SSN (Encrypted)</label>
              <input value={form.nationalId} onChange={(e) => setForm({ ...form, nationalId: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Address</label>
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">City</label>
              <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Emergency Contact Name</label>
              <input value={form.emergencyContactName} onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Emergency Contact Phone</label>
              <input value={form.emergencyContactPhone} onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Insurance Provider</label>
              <input value={form.insuranceProvider} onChange={(e) => setForm({ ...form, insuranceProvider: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Policy Number (Encrypted)</label>
              <input value={form.insurancePolicyNumber} onChange={(e) => setForm({ ...form, insurancePolicyNumber: e.target.value })} className="input-field" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Allergies</label>
            <input value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} placeholder="e.g., Penicillin, Latex, Peanuts" className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Chronic Conditions</label>
            <input value={form.chronicConditions} onChange={(e) => setForm({ ...form, chronicConditions: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Medical History</label>
            <textarea rows={3} value={form.medicalHistory} onChange={(e) => setForm({ ...form, medicalHistory: e.target.value })} className="input-field" />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : editing ? 'Update Patient' : 'Register Patient'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
