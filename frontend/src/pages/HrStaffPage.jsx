import { useCallback, useEffect, useState } from 'react';
import { UserCog, Plus, Check, X, DollarSign } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function HrStaffPage() {
  const [tab, setTab] = useState('staff');
  const [staff, setStaff] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [payroll, setPayroll] = useState([]);
  const [loading, setLoading] = useState(true);

  const [staffOpen, setStaffOpen] = useState(false);
  const [attOpen, setAttOpen] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [staffForm, setStaffForm] = useState({ firstName: '', lastName: '', email: '', phone: '', departmentId: '', designation: '', employmentType: 'Full-Time', joinDate: today, baseSalary: 4500, bankAccount: '' });
  const [attForm, setAttForm] = useState({ staffId: '', attendanceDate: today, checkIn: '08:45', checkOut: '17:00', status: 'Present' });
  const [shiftForm, setShiftForm] = useState({ staffId: '', shiftName: 'Morning', shiftDate: today, startTime: '08:00', endTime: '16:00', wardOrDept: 'Main Tower' });
  const [leaveForm, setLeaveForm] = useState({ staffId: '', leaveType: 'Annual', startDate: today, endDate: today, reason: '' });
  const [payForm, setPayForm] = useState({ staffId: '', payMonth: new Date().getMonth() + 1, payYear: new Date().getFullYear(), allowances: 300, overtimePay: 0, deductions: 250 });

  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, dRes, aRes, shRes, lRes, pRes] = await Promise.all([
        api.get('/hr/staff'),
        api.get('/departments'),
        api.get('/hr/attendance'),
        api.get('/hr/shifts'),
        api.get('/hr/leaves'),
        api.get('/hr/payroll'),
      ]);
      setStaff(sRes.data.staff || []);
      setDepartments(dRes.data.departments || []);
      setAttendance(aRes.data.attendance || []);
      setShifts(shRes.data.shifts || []);
      setLeaves(lRes.data.leaves || []);
      setPayroll(pRes.data.payroll || []);
    } catch {
      toast.error('Failed to load HR data');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const submitForm = async (url, payload, closeFn, msg) => {
    try {
      await api.post(url, payload);
      toast.success(msg);
      closeFn(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Operation failed');
    }
  };

  const leaveDecision = async (id, status) => {
    try {
      await api.patch(`/hr/leaves/${id}/decision`, { status });
      toast.success(`Leave ${status}`);
      loadData();
    } catch {
      toast.error('Failed');
    }
  };

  const paySalary = async (id) => {
    try {
      await api.post(`/hr/payroll/${id}/pay`);
      toast.success('Salary paid & recorded in Finance');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Staff & HR Management</h2>
          <p className="text-sm text-slate-500">Staff profiles, attendance, shift rosters, leave approvals & payroll disbursement</p>
        </div>
        {can('hr', 'write') && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { setAttForm({ ...attForm, staffId: staff[0]?.id || '' }); setAttOpen(true); }} className="btn-secondary text-xs">Mark Attendance</button>
            <button onClick={() => { setShiftForm({ ...shiftForm, staffId: staff[0]?.id || '' }); setShiftOpen(true); }} className="btn-secondary text-xs">Assign Shift</button>
            <button onClick={() => { setLeaveForm({ ...leaveForm, staffId: staff[0]?.id || '' }); setLeaveOpen(true); }} className="btn-secondary text-xs">Request Leave</button>
            <button onClick={() => { setPayForm({ ...payForm, staffId: staff[0]?.id || '' }); setPayOpen(true); }} className="btn-teal text-xs">Generate Payroll</button>
            <button onClick={() => { setStaffForm({ ...staffForm, departmentId: departments[0]?.id || '' }); setStaffOpen(true); }} className="btn-primary text-xs">
              <Plus className="w-4 h-4" /> Register Staff
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'staff', label: `Staff (${staff.length})` },
          { id: 'attendance', label: `Attendance (${attendance.length})` },
          { id: 'shifts', label: `Shifts (${shifts.length})` },
          { id: 'leaves', label: `Leaves (${leaves.length})` },
          { id: 'payroll', label: `Payroll (${payroll.length})` },
        ].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={tab === t.id ? 'btn-primary' : 'btn-secondary'}>
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : tab === 'staff' ? (
        <DataTable
          columns={[
            { key: 'staff_code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.staff_code}</span> },
            { key: 'name', header: 'Staff Member', accessor: (r) => `${r.first_name} ${r.last_name}`, render: (r) => <div><p className="font-medium">{r.first_name} {r.last_name}</p><p className="text-xs text-slate-500">{r.email}</p></div> },
            { key: 'designation', header: 'Designation' },
            { key: 'department_name', header: 'Department' },
            { key: 'employment_type', header: 'Type' },
            { key: 'base_salary', header: 'Base Salary', render: (r) => formatMoney(r.base_salary) },
            { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
          ]}
          data={staff}
          searchPlaceholder="Search staff..."
        />
      ) : tab === 'attendance' ? (
        <DataTable
          columns={[
            { key: 'staff_code', header: 'Code' },
            { key: 'staff_name', header: 'Staff' },
            { key: 'attendance_date', header: 'Date' },
            { key: 'check_in', header: 'Check In' },
            { key: 'check_out', header: 'Check Out' },
            { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
          ]}
          data={attendance}
        />
      ) : tab === 'shifts' ? (
        <DataTable
          columns={[
            { key: 'staff_name', header: 'Staff' },
            { key: 'shift_name', header: 'Shift' },
            { key: 'shift_date', header: 'Date' },
            { key: 'start_time', header: 'Time', render: (r) => `${r.start_time} – ${r.end_time}` },
            { key: 'ward_or_dept', header: 'Unit' },
          ]}
          data={shifts}
        />
      ) : tab === 'leaves' ? (
        <DataTable
          columns={[
            { key: 'staff_name', header: 'Staff' },
            { key: 'leave_type', header: 'Type' },
            { key: 'start_date', header: 'Dates', render: (r) => `${r.start_date} to ${r.end_date} (${r.days_count}d)` },
            { key: 'reason', header: 'Reason' },
            { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
            {
              key: 'actions',
              header: 'Decision',
              render: (r) =>
                can('hr', 'write') && r.status === 'Pending' && (
                  <div className="flex gap-1">
                    <button onClick={() => leaveDecision(r.id, 'Approved')} className="btn-teal px-2 py-1 text-xs"><Check className="w-3.5 h-3.5" /></button>
                    <button onClick={() => leaveDecision(r.id, 'Rejected')} className="btn-danger px-2 py-1 text-xs"><X className="w-3.5 h-3.5" /></button>
                  </div>
                ),
            },
          ]}
          data={leaves}
        />
      ) : (
        <DataTable
          columns={[
            { key: 'payroll_code', header: 'Payroll #' },
            { key: 'staff_name', header: 'Staff' },
            { key: 'pay_month', header: 'Period', render: (r) => `${r.pay_month}/${r.pay_year}` },
            { key: 'base_salary', header: 'Base', render: (r) => formatMoney(r.base_salary) },
            { key: 'net_salary', header: 'Net Pay', render: (r) => <strong>{formatMoney(r.net_salary)}</strong> },
            { key: 'payment_status', header: 'Status', render: (r) => <Badge>{r.payment_status}</Badge> },
            {
              key: 'actions',
              header: 'Disburse',
              render: (r) =>
                can('hr', 'write') && r.payment_status === 'Pending' && (
                  <button onClick={() => paySalary(r.id)} className="btn-teal px-2.5 py-1 text-xs">
                    <DollarSign className="w-3.5 h-3.5" /> Pay
                  </button>
                ),
            },
          ]}
          data={payroll}
        />
      )}

      {/* Modals */}
      <Modal open={staffOpen} onClose={() => setStaffOpen(false)} title="Register New Staff Member">
        <form onSubmit={(e) => { e.preventDefault(); submitForm('/hr/staff', staffForm, setStaffOpen, 'Staff registered'); }} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="First Name *" value={staffForm.firstName} onChange={(e) => setStaffForm({ ...staffForm, firstName: e.target.value })} className="input-field" />
            <input required placeholder="Last Name *" value={staffForm.lastName} onChange={(e) => setStaffForm({ ...staffForm, lastName: e.target.value })} className="input-field" />
            <input type="email" required placeholder="Email *" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} className="input-field" />
            <input required placeholder="Phone *" value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} className="input-field" />
            <select value={staffForm.departmentId} onChange={(e) => setStaffForm({ ...staffForm, departmentId: e.target.value })} className="input-field">
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <input required placeholder="Designation *" value={staffForm.designation} onChange={(e) => setStaffForm({ ...staffForm, designation: e.target.value })} className="input-field" />
            <input type="number" required placeholder="Base Salary" value={staffForm.baseSalary} onChange={(e) => setStaffForm({ ...staffForm, baseSalary: e.target.value })} className="input-field" />
            <input type="date" required value={staffForm.joinDate} onChange={(e) => setStaffForm({ ...staffForm, joinDate: e.target.value })} className="input-field" />
          </div>
          <input placeholder="Bank Account (Encrypted)" value={staffForm.bankAccount} onChange={(e) => setStaffForm({ ...staffForm, bankAccount: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setStaffOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Register Staff</button>
          </div>
        </form>
      </Modal>

      <Modal open={attOpen} onClose={() => setAttOpen(false)} title="Mark Daily Attendance">
        <form onSubmit={(e) => { e.preventDefault(); submitForm('/hr/attendance', attForm, setAttOpen, 'Attendance marked'); }} className="space-y-3">
          <select value={attForm.staffId} onChange={(e) => setAttForm({ ...attForm, staffId: e.target.value })} className="input-field">
            {staff.map((s) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input type="date" value={attForm.attendanceDate} onChange={(e) => setAttForm({ ...attForm, attendanceDate: e.target.value })} className="input-field" />
            <input type="time" value={attForm.checkIn} onChange={(e) => setAttForm({ ...attForm, checkIn: e.target.value })} className="input-field" />
            <input type="time" value={attForm.checkOut} onChange={(e) => setAttForm({ ...attForm, checkOut: e.target.value })} className="input-field" />
          </div>
          <select value={attForm.status} onChange={(e) => setAttForm({ ...attForm, status: e.target.value })} className="input-field">
            <option>Present</option><option>Late</option><option>Half-Day</option><option>Absent</option><option>On Leave</option>
          </select>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAttOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save Attendance</button>
          </div>
        </form>
      </Modal>

      <Modal open={shiftOpen} onClose={() => setShiftOpen(false)} title="Assign Staff Shift">
        <form onSubmit={(e) => { e.preventDefault(); submitForm('/hr/shifts', shiftForm, setShiftOpen, 'Shift assigned'); }} className="space-y-3">
          <select value={shiftForm.staffId} onChange={(e) => setShiftForm({ ...shiftForm, staffId: e.target.value })} className="input-field">
            {staff.map((s) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <select value={shiftForm.shiftName} onChange={(e) => setShiftForm({ ...shiftForm, shiftName: e.target.value })} className="input-field">
              <option>Morning</option><option>Afternoon</option><option>Night</option><option>General</option>
            </select>
            <input type="date" value={shiftForm.shiftDate} onChange={(e) => setShiftForm({ ...shiftForm, shiftDate: e.target.value })} className="input-field" />
          </div>
          <input placeholder="Ward or Department" value={shiftForm.wardOrDept} onChange={(e) => setShiftForm({ ...shiftForm, wardOrDept: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShiftOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Assign Shift</button>
          </div>
        </form>
      </Modal>

      <Modal open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Submit Leave Application">
        <form onSubmit={(e) => { e.preventDefault(); submitForm('/hr/leaves', leaveForm, setLeaveOpen, 'Leave submitted'); }} className="space-y-3">
          <select value={leaveForm.staffId} onChange={(e) => setLeaveForm({ ...leaveForm, staffId: e.target.value })} className="input-field">
            {staff.map((s) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
          </select>
          <select value={leaveForm.leaveType} onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })} className="input-field">
            <option>Annual</option><option>Sick</option><option>Casual</option><option>Maternity</option><option>Unpaid</option>
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input type="date" value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} className="input-field" />
            <input type="date" value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} className="input-field" />
          </div>
          <input required placeholder="Reason" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setLeaveOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Submit Leave</button>
          </div>
        </form>
      </Modal>

      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Generate Staff Payroll">
        <form onSubmit={(e) => { e.preventDefault(); submitForm('/hr/payroll', payForm, setPayOpen, 'Payroll generated'); }} className="space-y-3">
          <select value={payForm.staffId} onChange={(e) => setPayForm({ ...payForm, staffId: e.target.value })} className="input-field">
            {staff.map((s) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name} ({formatMoney(s.base_salary)})</option>)}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input type="number" placeholder="Allowances" value={payForm.allowances} onChange={(e) => setPayForm({ ...payForm, allowances: e.target.value })} className="input-field" />
            <input type="number" placeholder="Overtime" value={payForm.overtimePay} onChange={(e) => setPayForm({ ...payForm, overtimePay: e.target.value })} className="input-field" />
            <input type="number" placeholder="Deductions" value={payForm.deductions} onChange={(e) => setPayForm({ ...payForm, deductions: e.target.value })} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-teal">Generate Payroll</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
