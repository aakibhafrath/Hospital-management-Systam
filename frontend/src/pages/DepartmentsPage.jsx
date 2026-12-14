import { useCallback, useEffect, useState } from 'react';
import { Network, Plus, Edit, Trash2 } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function DepartmentsPage() {
  const [departments, setDepartments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ code: '', name: '', description: '', headDoctorId: '', phone: '', location: '' });

  const toast = useToast();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, docRes] = await Promise.all([
        api.get('/departments'),
        can('doctors', 'read') ? api.get('/doctors').catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
      ]);
      setDepartments(dRes.data.departments || []);
      setDoctors(docRes.data.doctors || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load departments');
    } finally {
      setLoading(false);
    }
  }, [can, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const payload = { ...form, headDoctorId: form.headDoctorId ? Number(form.headDoctorId) : null };
      if (editing) {
        await api.put(`/departments/${editing.id}`, payload);
        toast.success('Department updated');
      } else {
        await api.post('/departments', payload);
        toast.success('Custom department added');
      }
      setModalOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save department');
    }
  };

  const handleDelete = async (d) => {
    if (!window.confirm(`Delete department ${d.name}?`)) return;
    try {
      await api.delete(`/departments/${d.id}`);
      toast.success('Department deleted');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Cannot delete department');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Clinical Departments</h2>
          <p className="text-sm text-slate-500">Manage core hospital specialties and add custom departments</p>
        </div>
        {can('departments', 'write') && (
          <button
            onClick={() => {
              setEditing(null);
              setForm({ code: '', name: '', description: '', headDoctorId: '', phone: '', location: '' });
              setModalOpen(true);
            }}
            className="btn-primary"
          >
            <Plus className="w-4 h-4" /> Add Department
          </button>
        )}
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {departments.map((d) => (
            <div key={d.id} className="card p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-sky-700 dark:text-sky-400">
                    <Network className="w-4 h-4" /> {d.code}
                  </span>
                  <Badge variant={d.is_active ? 'green' : 'red'}>{d.is_active ? 'Active' : 'Inactive'}</Badge>
                </div>
                <h3 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">{d.name}</h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{d.description || 'Clinical specialty department'}</p>
              </div>

              <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex justify-between">
                  <span>Head: <strong>{d.head_doctor_name || 'Unassigned'}</strong></span>
                  <span>{d.location || '-'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>{d.doctor_count} Doctors • {d.staff_count} Staff • {d.ward_count} Wards</span>
                  {can('departments', 'write') && (
                    <div className="flex gap-1">
                      <button
                        onClick={() => {
                          setEditing(d);
                          setForm({
                            code: d.code,
                            name: d.name,
                            description: d.description || '',
                            headDoctorId: d.head_doctor_id || '',
                            phone: d.phone || '',
                            location: d.location || '',
                          });
                          setModalOpen(true);
                        }}
                        className="btn-secondary px-2 py-1"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => handleDelete(d)} className="btn-danger px-2 py-1">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit ${editing.name}` : 'Add Custom Department'}>
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="Code (e.g., ONCO) *" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="input-field" />
            <input required placeholder="Department Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field" />
          </div>
          <select value={form.headDoctorId} onChange={(e) => setForm({ ...form, headDoctorId: e.target.value })} className="input-field">
            <option value="">Select Head Doctor (optional)</option>
            {doctors.map((doc) => <option key={doc.id} value={doc.id}>{doc.full_name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="Phone Extension" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input-field" />
            <input placeholder="Building / Floor Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className="input-field" />
          </div>
          <textarea rows={2} placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">{editing ? 'Update' : 'Create Department'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
