import { useCallback, useEffect, useState } from 'react';
import { Settings as SettingsIcon, Users, Shield, Database, FileClock, Download, Upload, Plus } from 'lucide-react';
import api, { downloadFile } from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

const ALL_MODULES = [
  'dashboard', 'patients', 'doctors', 'appointments', 'opd', 'ipd', 'beds',
  'emergency', 'pharmacy', 'laboratory', 'billing', 'finance', 'hr',
  'inventory', 'departments', 'reports', 'notifications', 'settings',
];

export default function SettingsPage() {
  const [tab, setTab] = useState('hospital');
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  const { settings, refreshSettings } = useSettings();
  const [hospForm, setHospForm] = useState({});
  const [userOpen, setUserOpen] = useState(false);
  const [userForm, setUserForm] = useState({ fullName: '', email: '', phone: '', password: '', roleId: '' });

  const toast = useToast();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [hRes, uRes, lRes] = await Promise.all([
        api.get('/settings/hospital'),
        api.get('/settings/users'),
        api.get('/settings/audit-logs'),
      ]);
      const h = hRes.data.settings || {};
      setHospForm({
        hospitalName: h.hospital_name || '',
        tagline: h.tagline || '',
        address: h.address || '',
        city: h.city || '',
        country: h.country || '',
        phone: h.phone || '',
        email: h.email || '',
        website: h.website || '',
        currencyCode: h.currency_code || 'USD',
        currencySymbol: h.currency_symbol || '$',
        timezone: h.timezone || 'America/New_York',
        taxRateDefault: h.tax_rate_default ?? 5,
        appointmentSlotMinutes: h.appointment_slot_minutes ?? 30,
        sessionTimeoutMinutes: h.session_timeout_minutes ?? 480,
      });
      setUsers(uRes.data.users || []);
      setRoles(uRes.data.roles || []);
      setLogs(lRes.data.logs || []);
    } catch {
      toast.error('Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const saveHospital = async (e) => {
    e.preventDefault();
    try {
      await api.put('/settings/hospital', hospForm);
      await refreshSettings();
      toast.success('Hospital configuration saved');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Save failed');
    }
  };

  const uploadLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('logo', file);
    try {
      await api.post('/settings/hospital/logo', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      await refreshSettings();
      toast.success('Hospital logo updated');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Logo upload failed');
    }
  };

  const createUser = async (e) => {
    e.preventDefault();
    try {
      await api.post('/settings/users', userForm);
      toast.success('User account created');
      setUserOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to create user');
    }
  };

  const toggleUserStatus = async (u) => {
    const next = u.status === 'Active' ? 'Inactive' : 'Active';
    await api.patch(`/settings/users/${u.id}`, { status: next });
    toast.success(`User ${next}`);
    loadData();
  };

  const toggleRolePerm = async (role, mod) => {
    if (role.slug === 'super-admin') return toast.info('Super Admin retains full wildcard access');
    let perms = [];
    try {
      perms = JSON.parse(role.permissions_json || '[]');
    } catch {
      perms = [];
    }
    const updated = perms.includes(mod) ? perms.filter((p) => p !== mod) : [...perms, mod];
    await api.put(`/settings/roles/${role.id}/permissions`, { permissions: updated });
    toast.success(`Updated ${role.name} permissions`);
    loadData();
  };

  const handleRestoreUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      const res = await api.post('/settings/restore', { backup });
      toast.success(`${res.data.message} (${res.data.tablesVerified} tables)`);
    } catch {
      toast.error('Invalid backup file');
    }
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">System Settings & Administration</h2>
          <p className="text-sm text-slate-500">Hospital profile, currency/timezone, users, RBAC matrix, backups & audit logs</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'hospital', label: 'Hospital Info', icon: SettingsIcon },
          { id: 'users', label: `Users (${users.length})`, icon: Users },
          { id: 'roles', label: 'Role Permissions', icon: Shield },
          { id: 'backup', label: 'Backup & Restore', icon: Database },
          { id: 'audit', label: `Audit Logs (${logs.length})`, icon: FileClock },
        ].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={tab === t.id ? 'btn-primary' : 'btn-secondary'}>
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'hospital' && (
        <form onSubmit={saveHospital} className="card p-6 space-y-4 max-w-4xl">
          <div className="flex items-center gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            {settings?.logo_url && <img src={settings.logo_url} alt="Hospital Logo" className="w-16 h-16 rounded-xl object-cover border" />}
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">Hospital Logo</label>
              <input type="file" accept="image/*" onChange={uploadLogo} className="text-xs" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><label className="block text-xs font-medium mb-1">Hospital Name</label><input value={hospForm.hospitalName} onChange={(e) => setHospForm({ ...hospForm, hospitalName: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">Tagline</label><input value={hospForm.tagline} onChange={(e) => setHospForm({ ...hospForm, tagline: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">Phone</label><input value={hospForm.phone} onChange={(e) => setHospForm({ ...hospForm, phone: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">Email</label><input value={hospForm.email} onChange={(e) => setHospForm({ ...hospForm, email: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">Address</label><input value={hospForm.address} onChange={(e) => setHospForm({ ...hospForm, address: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">City</label><input value={hospForm.city} onChange={(e) => setHospForm({ ...hospForm, city: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">Currency Code</label><input value={hospForm.currencyCode} onChange={(e) => setHospForm({ ...hospForm, currencyCode: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">Currency Symbol</label><input value={hospForm.currencySymbol} onChange={(e) => setHospForm({ ...hospForm, currencySymbol: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">Timezone</label><input value={hospForm.timezone} onChange={(e) => setHospForm({ ...hospForm, timezone: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">Default Tax Rate (%)</label><input type="number" step="0.1" value={hospForm.taxRateDefault} onChange={(e) => setHospForm({ ...hospForm, taxRateDefault: e.target.value })} className="input-field" /></div>
            <div><label className="block text-xs font-medium mb-1">Session Timeout (Minutes)</label><input type="number" value={hospForm.sessionTimeoutMinutes} onChange={(e) => setHospForm({ ...hospForm, sessionTimeoutMinutes: e.target.value })} className="input-field" /></div>
          </div>
          {can('settings', 'write') && (
            <div className="flex justify-end">
              <button type="submit" className="btn-primary">Save Configuration</button>
            </div>
          )}
        </form>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          {can('settings', 'write') && (
            <div className="flex justify-end">
              <button onClick={() => { setUserForm({ fullName: '', email: '', phone: '', password: '', roleId: roles[1]?.id || '' }); setUserOpen(true); }} className="btn-primary">
                <Plus className="w-4 h-4" /> Add System User
              </button>
            </div>
          )}
          <DataTable
            columns={[
              { key: 'full_name', header: 'Name' },
              { key: 'email', header: 'Email' },
              { key: 'role_name', header: 'Role', render: (r) => <Badge variant="blue">{r.role_name}</Badge> },
              { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
              { key: 'last_login', header: 'Last Login', render: (r) => r.last_login || 'Never' },
              {
                key: 'actions',
                header: 'Toggle',
                render: (r) =>
                  can('settings', 'write') && r.role_slug !== 'super-admin' && (
                    <button onClick={() => toggleUserStatus(r)} className="btn-secondary px-2.5 py-1 text-xs">
                      {r.status === 'Active' ? 'Deactivate' : 'Activate'}
                    </button>
                  ),
              },
            ]}
            data={users}
          />
        </div>
      )}

      {tab === 'roles' && (
        <div className="card p-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800">
                <th className="p-2 text-left">Role</th>
                {ALL_MODULES.map((m) => <th key={m} className="p-2 text-center capitalize">{m}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {roles.map((role) => {
                let perms = [];
                try { perms = JSON.parse(role.permissions_json || '[]'); } catch { perms = []; }
                const isAll = perms.includes('*');
                return (
                  <tr key={role.id}>
                    <td className="p-2 font-semibold whitespace-nowrap">{role.name}</td>
                    {ALL_MODULES.map((m) => {
                      const has = isAll || perms.includes(m) || perms.includes(`${m}:read`) || perms.includes(`${m}:self`);
                      return (
                        <td key={m} className="p-2 text-center">
                          <input type="checkbox" checked={has} disabled={isAll} onChange={() => toggleRolePerm(role, m)} />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'backup' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="card p-6 space-y-3">
            <h3 className="font-bold text-lg">Export Database Snapshot</h3>
            <p className="text-sm text-slate-500">Download a complete JSON backup of clinical, operational, billing, and system configuration tables.</p>
            <button onClick={() => downloadFile('/settings/backup', `hms-backup-${new Date().toISOString().slice(0, 10)}.json`)} className="btn-primary">
              <Download className="w-4 h-4" /> Download Full Backup
            </button>
          </div>
          <div className="card p-6 space-y-3">
            <h3 className="font-bold text-lg">Verify & Restore Backup</h3>
            <p className="text-sm text-slate-500">Upload a previously exported HMS JSON snapshot to validate integrity before restoring.</p>
            <label className="btn-secondary cursor-pointer inline-flex">
              <Upload className="w-4 h-4" /> Select Backup JSON
              <input type="file" accept=".json" onChange={handleRestoreUpload} className="hidden" />
            </label>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <DataTable
          columns={[
            { key: 'created_at', header: 'Timestamp' },
            { key: 'user_email', header: 'User' },
            { key: 'user_role', header: 'Role' },
            { key: 'module', header: 'Module', render: (r) => <Badge variant="blue">{r.module}</Badge> },
            { key: 'action', header: 'Action', render: (r) => <span className="font-mono text-xs font-semibold">{r.action}</span> },
            { key: 'ip_address', header: 'IP' },
          ]}
          data={logs}
          searchPlaceholder="Search audit logs..."
        />
      )}

      <Modal open={userOpen} onClose={() => setUserOpen(false)} title="Create System User Account">
        <form onSubmit={createUser} className="space-y-3">
          <input required placeholder="Full Name *" value={userForm.fullName} onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })} className="input-field" />
          <input type="email" required placeholder="Email *" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} className="input-field" />
          <input placeholder="Phone" value={userForm.phone} onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })} className="input-field" />
          <input type="password" placeholder="Password (Default: MedCore@123)" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} className="input-field" />
          <select required value={userForm.roleId} onChange={(e) => setUserForm({ ...userForm, roleId: e.target.value })} className="input-field">
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUserOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Create User</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
