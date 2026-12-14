import { useCallback, useEffect, useState } from 'react';
import { Plus, Edit, Calendar, BarChart2, UserX } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function DoctorsPage() {
  const [doctors, setDoctors] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [schedModal, setSchedModal] = useState(null);
  const [schedRows, setSchedRows] = useState([]);
  const [perfModal, setPerfModal] = useState(null);

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    departmentId: '',
    specialization: '',
    qualification: '',
    licenseNumber: '',
    experienceYears: 5,
    consultationFee: 150,
    availabilityStatus: 'Available',
    bio: '',
  });

  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [docRes, deptRes] = await Promise.all([api.get('/doctors'), api.get('/departments')]);
      setDoctors(docRes.data.doctors || []);
      setDepartments(deptRes.data.departments || []);
    } catch {
      toast.error('Failed to load doctors');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      fullName: '',
      email: '',
      phone: '',
      password: '',
      departmentId: departments[0]?.id || '',
      specialization: '',
      qualification: '',
      licenseNumber: '',
      experienceYears: 5,
      consultationFee: 150,
      availabilityStatus: 'Available',
      bio: '',
    });
    setModalOpen(true);
  };

  const openEdit = (d) => {
    setEditing(d);
    setForm({
      fullName: d.full_name,
      email: d.email,
      phone: d.phone,
      password: '',
      departmentId: d.department_id,
      specialization: d.specialization,
      qualification: d.qualification,
      licenseNumber: d.license_number,
      experienceYears: d.experience_years,
      consultationFee: d.consultation_fee,
      availabilityStatus: d.availability_status,
      bio: d.bio || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const payload = { ...form, departmentId: Number(form.departmentId) };
      if (!payload.password) delete payload.password;
      if (editing) {
        await api.put(`/doctors/${editing.id}`, payload);
        toast.success('Doctor profile updated');
      } else {
        await api.post('/doctors', payload);
        toast.success('Doctor added to roster');
      }
      setModalOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Save failed');
    }
  };

  const openSchedules = (d) => {
    setSchedModal(d);
    const existing = d.schedules || [];
    const rows = DAYS.map((name, idx) => {
      const found = existing.find((s) => Number(s.day_of_week) === idx);
      return {
        dayOfWeek: idx,
        dayName: name,
        isActive: found ? Boolean(found.is_active) : idx >= 1 && idx <= 5,
        startTime: found?.start_time || '09:00',
        endTime: found?.end_time || '17:00',
        slotDurationMinutes: found?.slot_duration_minutes || 30,
      };
    });
    setSchedRows(rows);
  };

  const saveSchedules = async () => {
    try {
      await api.put(`/doctors/${schedModal.id}/schedules`, {
        schedules: schedRows.filter((r) => r.isActive),
      });
      toast.success('Doctor schedules updated');
      setSchedModal(null);
      loadData();
    } catch {
      toast.error('Failed to save schedule');
    }
  };

  const viewPerformance = async (d) => {
    try {
      const res = await api.get(`/doctors/${d.id}/performance`);
      setPerfModal(res.data);
    } catch {
      toast.error('Failed to load performance report');
    }
  };

  const deactivate = async (d) => {
    if (!window.confirm(`Deactivate ${d.full_name}?`)) return;
    try {
      await api.delete(`/doctors/${d.id}`);
      toast.success('Doctor deactivated');
      loadData();
    } catch {
      toast.error('Failed to deactivate doctor');
    }
  };

  const columns = [
    { key: 'doctor_code', header: 'Code', render: (r) => <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">{r.doctor_code}</span> },
    {
      key: 'full_name',
      header: 'Doctor',
      render: (r) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-white">{r.full_name}</p>
          <p className="text-xs text-slate-500">{r.qualification}</p>
        </div>
      ),
    },
    { key: 'department_name', header: 'Department' },
    { key: 'specialization', header: 'Specialization' },
    { key: 'consultation_fee', header: 'Fee', render: (r) => formatMoney(r.consultation_fee) },
    { key: 'availability_status', header: 'Availability', render: (r) => <Badge>{r.availability_status}</Badge> },
    { key: 'total_appointments', header: 'Apts / OPD', render: (r) => <span>{r.total_appointments} / {r.completed_opd}</span> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button onClick={() => viewPerformance(r)} className="btn-secondary px-2 py-1 text-xs" title="Performance Report">
            <BarChart2 className="w-3.5 h-3.5" />
          </button>
          {can('doctors', 'write') && (
            <>
              <button onClick={() => openSchedules(r)} className="btn-secondary px-2 py-1 text-xs" title="Schedules">
                <Calendar className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => openEdit(r)} className="btn-secondary px-2 py-1 text-xs" title="Edit">
                <Edit className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => deactivate(r)} className="btn-danger px-2 py-1 text-xs" title="Deactivate">
                <UserX className="w-3.5 h-3.5" />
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
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Doctor Management</h2>
          <p className="text-sm text-slate-500">Manage physicians, departments, schedules, fees, and performance reports</p>
        </div>
        {can('doctors', 'write') && (
          <button onClick={openCreate} className="btn-primary">
            <Plus className="w-4 h-4" />
            Add Doctor
          </button>
        )}
      </div>

      {loading ? <LoadingSpinner /> : <DataTable columns={columns} data={doctors} searchPlaceholder="Search doctors, specialization..." />}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Doctor Profile' : 'Add New Doctor'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name *</label>
              <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="Dr. Jane Doe" className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email *</label>
              <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone *</label>
              <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input-field" />
            </div>
            {!editing && (
              <div>
                <label className="block text-xs font-medium mb-1">Login Password</label>
                <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Default: Doctor@123" className="input-field" />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium mb-1">Department *</label>
              <select required value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="input-field">
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Specialization *</label>
              <input required value={form.specialization} onChange={(e) => setForm({ ...form, specialization: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Qualifications *</label>
              <input required value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} placeholder="MD, FACS" className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">License Number *</label>
              <input required value={form.licenseNumber} onChange={(e) => setForm({ ...form, licenseNumber: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Experience (Years)</label>
              <input type="number" min="0" value={form.experienceYears} onChange={(e) => setForm({ ...form, experienceYears: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Consultation Fee</label>
              <input type="number" min="0" step="0.01" value={form.consultationFee} onChange={(e) => setForm({ ...form, consultationFee: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Availability Status</label>
              <select value={form.availabilityStatus} onChange={(e) => setForm({ ...form, availabilityStatus: e.target.value })} className="input-field">
                <option>Available</option>
                <option>In Surgery</option>
                <option>On Leave</option>
                <option>Off Duty</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Biography / Notes</label>
            <textarea rows={2} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">{editing ? 'Update Doctor' : 'Create Doctor'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(schedModal)} onClose={() => setSchedModal(null)} title={`Weekly Schedule — ${schedModal?.full_name}`}>
        <div className="space-y-3">
          {schedRows.map((row, idx) => (
            <div key={row.dayOfWeek} className="grid grid-cols-5 gap-2 items-center border-b border-slate-100 dark:border-slate-800 pb-2 text-xs">
              <label className="flex items-center gap-2 font-medium col-span-2">
                <input
                  type="checkbox"
                  checked={row.isActive}
                  onChange={(e) => {
                    const copy = [...schedRows];
                    copy[idx].isActive = e.target.checked;
                    setSchedRows(copy);
                  }}
                />
                {row.dayName}
              </label>
              <input
                type="time"
                disabled={!row.isActive}
                value={row.startTime}
                onChange={(e) => {
                  const copy = [...schedRows];
                  copy[idx].startTime = e.target.value;
                  setSchedRows(copy);
                }}
                className="input-field py-1"
              />
              <input
                type="time"
                disabled={!row.isActive}
                value={row.endTime}
                onChange={(e) => {
                  const copy = [...schedRows];
                  copy[idx].endTime = e.target.value;
                  setSchedRows(copy);
                }}
                className="input-field py-1"
              />
              <select
                disabled={!row.isActive}
                value={row.slotDurationMinutes}
                onChange={(e) => {
                  const copy = [...schedRows];
                  copy[idx].slotDurationMinutes = Number(e.target.value);
                  setSchedRows(copy);
                }}
                className="input-field py-1"
              >
                <option value={15}>15m</option>
                <option value={20}>20m</option>
                <option value={30}>30m</option>
                <option value={45}>45m</option>
              </select>
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-3">
            <button onClick={() => setSchedModal(null)} className="btn-secondary">Cancel</button>
            <button onClick={saveSchedules} className="btn-primary">Save Schedule</button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(perfModal)} onClose={() => setPerfModal(null)} title={`Doctor Performance — ${perfModal?.doctor?.full_name}`}>
        {perfModal && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
            <div className="card p-4">
              <p className="text-xs text-slate-500">OPD Completed / Total</p>
              <p className="text-xl font-bold mt-1">{perfModal.performance.opdCompleted} / {perfModal.performance.opdTotal}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500">Active / Total IPD</p>
              <p className="text-xl font-bold mt-1">{perfModal.performance.ipdActive} / {perfModal.performance.ipdTotal}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500">Lab Orders Issued</p>
              <p className="text-xl font-bold mt-1">{perfModal.performance.labOrdersIssued}</p>
            </div>
            <div className="card p-4 sm:col-span-3">
              <p className="text-xs text-slate-500">Consultation Revenue Generated</p>
              <p className="text-2xl font-bold text-teal-600 mt-1">{formatMoney(perfModal.performance.consultationRevenue)}</p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
