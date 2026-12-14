import { useCallback, useEffect, useState } from 'react';
import { BedDouble, Plus, Building2, History } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import Badge from '../components/ui/Badge';
import Modal from '../components/ui/Modal';
import StatCard from '../components/ui/StatCard';
import DataTable from '../components/ui/DataTable';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function BedsPage() {
  const [hierarchy, setHierarchy] = useState(null);
  const [allocations, setAllocations] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('board');
  const [createType, setCreateType] = useState(null); // 'building' | 'floor' | 'ward' | 'room' | 'bed'
  const [form, setForm] = useState({});

  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [hRes, aRes, dRes] = await Promise.all([
        api.get('/beds/hierarchy'),
        api.get('/beds/allocations'),
        api.get('/departments'),
      ]);
      setHierarchy(hRes.data);
      setAllocations(aRes.data.allocations || []);
      setDepartments(dRes.data.departments || []);
    } catch {
      toast.error('Failed to load bed & ward data');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateBedStatus = async (bedId, status) => {
    try {
      await api.patch(`/beds/beds/${bedId}/status`, { status });
      toast.success(`Bed status changed to ${status}`);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Status update failed');
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      const endpoints = {
        building: '/beds/buildings',
        floor: '/beds/floors',
        ward: '/beds/wards',
        room: '/beds/rooms',
        bed: '/beds/beds',
      };
      await api.post(endpoints[createType], form);
      toast.success(`${createType} created`);
      setCreateType(null);
      setForm({});
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to create');
    }
  };

  if (loading || !hierarchy) return <LoadingSpinner />;

  const { buildings, floors, wards, rooms, beds, summary } = hierarchy;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Bed & Ward Management</h2>
          <p className="text-sm text-slate-500">Hospital buildings, floors, wards, rooms, bed status tracking & allocation history</p>
        </div>
        {can('beds', 'write') && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { setForm({ floorsCount: 2 }); setCreateType('building'); }} className="btn-secondary text-xs">
              <Building2 className="w-3.5 h-3.5" /> + Building
            </button>
            <button onClick={() => { setForm({ buildingId: buildings[0]?.id || '', floorNumber: 1 }); setCreateType('floor'); }} className="btn-secondary text-xs">
              + Floor
            </button>
            <button onClick={() => { setForm({ floorId: floors[0]?.id || '', departmentId: departments[0]?.id || '', wardType: 'General', dailyRate: 180, capacity: 10 }); setCreateType('ward'); }} className="btn-secondary text-xs">
              + Ward
            </button>
            <button onClick={() => { setForm({ wardId: wards[0]?.id || '', roomType: 'Standard', dailyRate: 180 }); setCreateType('room'); }} className="btn-secondary text-xs">
              + Room
            </button>
            <button onClick={() => { setForm({ wardId: wards[0]?.id || '', roomId: rooms[0]?.id || '', bedType: 'Standard', dailyRate: 180 }); setCreateType('bed'); }} className="btn-primary text-xs">
              <Plus className="w-3.5 h-3.5" /> Add Bed
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <StatCard title="Total Beds" value={summary.total} icon={BedDouble} color="sky" />
        <StatCard title="Available" value={summary.available} color="emerald" />
        <StatCard title="Occupied" value={summary.occupied} color="teal" />
        <StatCard title="Cleaning" value={summary.cleaning} color="amber" />
        <StatCard title="Maintenance" value={summary.maintenance} color="rose" />
      </div>

      <div className="flex gap-2">
        <button onClick={() => setTab('board')} className={tab === 'board' ? 'btn-primary' : 'btn-secondary'}>
          <BedDouble className="w-4 h-4" /> Ward & Bed Board
        </button>
        <button onClick={() => setTab('history')} className={tab === 'history' ? 'btn-primary' : 'btn-secondary'}>
          <History className="w-4 h-4" /> Allocation History ({allocations.length})
        </button>
      </div>

      {tab === 'board' ? (
        <div className="space-y-6">
          {wards.map((w) => {
            const wardBeds = beds.filter((b) => b.ward_id === w.id);
            return (
              <div key={w.id} className="card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {w.name} <span className="text-xs font-mono text-slate-400">({w.code})</span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      {w.building_name} • {w.floor_name} • Type: {w.ward_type} • Rate: {formatMoney(w.daily_rate)}/day
                    </p>
                  </div>
                  <Badge variant="blue">{wardBeds.filter((b) => b.status === 'Available').length} / {wardBeds.length} Available</Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                  {wardBeds.map((b) => (
                    <div
                      key={b.id}
                      className={`rounded-xl border p-3.5 transition ${
                        b.status === 'Available'
                          ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20'
                          : b.status === 'Occupied'
                            ? 'border-teal-200 bg-teal-50/50 dark:border-teal-900 dark:bg-teal-950/20'
                            : b.status === 'Cleaning'
                              ? 'border-amber-200 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/20'
                              : 'border-rose-200 bg-rose-50/50 dark:border-rose-900 dark:bg-rose-950/20'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm">{b.bed_number}</span>
                        <Badge>{b.status}</Badge>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">{b.bed_type} • {formatMoney(b.daily_rate)}/day</p>
                      {b.patient_name && (
                        <p className="mt-1.5 text-xs font-semibold text-teal-800 dark:text-teal-300">
                          Patient: {b.patient_name} ({b.patient_code})
                        </p>
                      )}
                      {can('beds', 'write') && b.status !== 'Occupied' && (
                        <div className="mt-3 flex gap-1.5">
                          {b.status !== 'Available' && (
                            <button onClick={() => updateBedStatus(b.id, 'Available')} className="btn-secondary px-2 py-1 text-[11px]">
                              Mark Ready
                            </button>
                          )}
                          {b.status !== 'Cleaning' && (
                            <button onClick={() => updateBedStatus(b.id, 'Cleaning')} className="btn-secondary px-2 py-1 text-[11px]">
                              Cleaning
                            </button>
                          )}
                          {b.status !== 'Maintenance' && (
                            <button onClick={() => updateBedStatus(b.id, 'Maintenance')} className="btn-secondary px-2 py-1 text-[11px]">
                              Maint.
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <DataTable
          columns={[
            { key: 'bed_number', header: 'Bed' },
            { key: 'ward_name', header: 'Ward' },
            { key: 'patient_name', header: 'Patient' },
            { key: 'allocated_at', header: 'Allocated At' },
            { key: 'released_at', header: 'Released At', render: (r) => r.released_at || 'Active' },
            { key: 'release_reason', header: 'Notes', render: (r) => r.release_reason || r.notes || '-' },
          ]}
          data={allocations}
          searchPlaceholder="Search bed allocation history..."
        />
      )}

      <Modal open={Boolean(createType)} onClose={() => setCreateType(null)} title={`Add ${createType || ''}`}>
        <form onSubmit={handleCreate} className="space-y-4">
          {createType === 'building' && (
            <>
              <input required placeholder="Building Name" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field" />
              <input required placeholder="Code (e.g., BLD-C)" value={form.code || ''} onChange={(e) => setForm({ ...form, code: e.target.value })} className="input-field" />
              <input type="number" placeholder="Floors Count" value={form.floorsCount || 1} onChange={(e) => setForm({ ...form, floorsCount: e.target.value })} className="input-field" />
            </>
          )}
          {createType === 'floor' && (
            <>
              <select required value={form.buildingId || ''} onChange={(e) => setForm({ ...form, buildingId: e.target.value })} className="input-field">
                {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input type="number" required placeholder="Floor Number" value={form.floorNumber || 1} onChange={(e) => setForm({ ...form, floorNumber: e.target.value })} className="input-field" />
              <input required placeholder="Floor Name" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field" />
            </>
          )}
          {createType === 'ward' && (
            <>
              <select required value={form.floorId || ''} onChange={(e) => setForm({ ...form, floorId: e.target.value })} className="input-field">
                {floors.map((f) => <option key={f.id} value={f.id}>{f.name} (Floor {f.floor_number})</option>)}
              </select>
              <select value={form.departmentId || ''} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="input-field">
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <input required placeholder="Ward Name" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field" />
              <input required placeholder="Ward Code (e.g., WRD-PED)" value={form.code || ''} onChange={(e) => setForm({ ...form, code: e.target.value })} className="input-field" />
              <select value={form.wardType || 'General'} onChange={(e) => setForm({ ...form, wardType: e.target.value })} className="input-field">
                <option>General</option><option>Semi-Private</option><option>Private</option><option>ICU</option><option>NICU</option><option>Emergency</option>
              </select>
              <input type="number" placeholder="Daily Rate ($)" value={form.dailyRate || 180} onChange={(e) => setForm({ ...form, dailyRate: e.target.value })} className="input-field" />
            </>
          )}
          {createType === 'room' && (
            <>
              <select required value={form.wardId || ''} onChange={(e) => setForm({ ...form, wardId: e.target.value })} className="input-field">
                {wards.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
              <input required placeholder="Room Number" value={form.roomNumber || ''} onChange={(e) => setForm({ ...form, roomNumber: e.target.value })} className="input-field" />
              <input placeholder="Room Type" value={form.roomType || 'Standard'} onChange={(e) => setForm({ ...form, roomType: e.target.value })} className="input-field" />
            </>
          )}
          {createType === 'bed' && (
            <>
              <select required value={form.wardId || ''} onChange={(e) => setForm({ ...form, wardId: e.target.value })} className="input-field">
                {wards.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
              <input required placeholder="Bed Number (e.g., GW-B09)" value={form.bedNumber || ''} onChange={(e) => setForm({ ...form, bedNumber: e.target.value })} className="input-field" />
              <input placeholder="Bed Type" value={form.bedType || 'Standard'} onChange={(e) => setForm({ ...form, bedType: e.target.value })} className="input-field" />
              <input type="number" placeholder="Daily Rate ($)" value={form.dailyRate || 180} onChange={(e) => setForm({ ...form, dailyRate: e.target.value })} className="input-field" />
            </>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateType(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Create</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
