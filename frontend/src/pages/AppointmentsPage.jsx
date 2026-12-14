import { useCallback, useEffect, useState } from 'react';
import { Plus, Calendar as CalIcon, List, Bell, RefreshCw, XCircle, CheckCircle } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function AppointmentsPage() {
  const [appointments, setAppointments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState('list');
  const [doctorFilter, setDoctorFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [bookOpen, setBookOpen] = useState(false);
  const [reschedApt, setReschedApt] = useState(null);
  const [slots, setSlots] = useState([]);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    patientId: '',
    doctorId: '',
    appointmentDate: today,
    startTime: '',
    endTime: '',
    type: 'OPD',
    reason: '',
  });

  const toast = useToast();
  const { can, user } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [aptRes, patRes, docRes] = await Promise.all([
        api.get('/appointments', { params: { doctorId: doctorFilter || undefined, status: statusFilter } }),
        api.get('/patients', { params: { limit: 100 } }),
        api.get('/doctors'),
      ]);
      setAppointments(aptRes.data.appointments || []);
      setPatients(patRes.data.patients || []);
      setDoctors(docRes.data.doctors || []);
    } catch {
      toast.error('Failed to load appointments');
    } finally {
      setLoading(false);
    }
  }, [doctorFilter, statusFilter, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const fetchSlots = async (docId, date) => {
    if (!docId || !date) return;
    try {
      const res = await api.get('/appointments/slots', { params: { doctorId: docId, date } });
      setSlots(res.data.slots || []);
    } catch {
      setSlots([]);
    }
  };

  useEffect(() => {
    if (form.doctorId && form.appointmentDate) {
      fetchSlots(form.doctorId, form.appointmentDate);
    }
  }, [form.doctorId, form.appointmentDate]);

  const openBook = () => {
    const defPat = user?.patientId || patients[0]?.id || '';
    const defDoc = doctors[0]?.id || '';
    setForm({
      patientId: defPat,
      doctorId: defDoc,
      appointmentDate: today,
      startTime: '',
      endTime: '',
      type: 'OPD',
      reason: '',
    });
    setBookOpen(true);
  };

  const handleBook = async (e) => {
    e.preventDefault();
    if (!form.startTime) return toast.error('Please select an available time slot');
    try {
      await api.post('/appointments', form);
      toast.success('Appointment booked & notification sent');
      setBookOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Booking failed');
    }
  };

  const handleReschedule = async (e) => {
    e.preventDefault();
    try {
      await api.patch(`/appointments/${reschedApt.id}/reschedule`, {
        doctorId: form.doctorId,
        appointmentDate: form.appointmentDate,
        startTime: form.startTime,
        endTime: form.endTime,
      });
      toast.success('Appointment rescheduled');
      setReschedApt(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Reschedule failed');
    }
  };

  const updateStatus = async (id, status) => {
    try {
      await api.patch(`/appointments/${id}/status`, { status });
      toast.success(`Status updated to ${status}`);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed');
    }
  };

  const sendReminder = async (id) => {
    try {
      await api.post(`/appointments/${id}/remind`);
      toast.success('Email/SMS appointment reminder logged');
    } catch {
      toast.error('Failed to send reminder');
    }
  };

  const columns = [
    { key: 'appointment_code', header: 'Code', render: (r) => <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">{r.appointment_code}</span> },
    { key: 'appointment_date', header: 'Date & Time', render: (r) => <span>{r.appointment_date} • <strong>{r.start_time}</strong>–{r.end_time}</span> },
    { key: 'patient_name', header: 'Patient' },
    { key: 'doctor_name', header: 'Doctor', render: (r) => <span>{r.doctor_name} <span className="text-xs text-slate-400">({r.department_name})</span></span> },
    { key: 'type', header: 'Type', render: (r) => <Badge variant="teal">{r.type}</Badge> },
    { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1">
          {can('appointments', 'write') && (
            <>
              {r.status === 'Scheduled' && (
                <button onClick={() => updateStatus(r.id, 'Confirmed')} className="btn-secondary px-2 py-1 text-xs" title="Confirm">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                </button>
              )}
              {!['Cancelled', 'Completed'].includes(r.status) && (
                <>
                  <button
                    onClick={() => {
                      setReschedApt(r);
                      setForm({ ...form, doctorId: r.doctor_id, appointmentDate: r.appointment_date, startTime: r.start_time, endTime: r.end_time });
                    }}
                    className="btn-secondary px-2 py-1 text-xs"
                    title="Reschedule"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => updateStatus(r.id, 'Cancelled')} className="btn-danger px-2 py-1 text-xs" title="Cancel">
                    <XCircle className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button onClick={() => sendReminder(r.id)} className="btn-secondary px-2 py-1 text-xs" title="Send Reminder">
                <Bell className="w-3.5 h-3.5 text-sky-600" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  // Group by date for calendar view
  const groupedByDate = appointments.reduce((acc, a) => {
    if (!acc[a.appointment_date]) acc[a.appointment_date] = [];
    acc[a.appointment_date].push(a);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Appointment Scheduling</h2>
          <p className="text-sm text-slate-500">Slot-checked bookings with automatic double-booking prevention</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setViewMode(viewMode === 'list' ? 'calendar' : 'list')} className="btn-secondary">
            {viewMode === 'list' ? <CalIcon className="w-4 h-4" /> : <List className="w-4 h-4" />}
            {viewMode === 'list' ? 'Calendar View' : 'Table View'}
          </button>
          {can('appointments', 'write') && (
            <button onClick={openBook} className="btn-primary">
              <Plus className="w-4 h-4" />
              Book Appointment
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : viewMode === 'list' ? (
        <DataTable
          columns={columns}
          data={appointments}
          searchPlaceholder="Search appointments..."
          filters={
            <>
              <select value={doctorFilter} onChange={(e) => setDoctorFilter(e.target.value)} className="input-field w-auto">
                <option value="">All Doctors</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.full_name}</option>
                ))}
              </select>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-field w-auto">
                <option value="all">All Statuses</option>
                <option value="Scheduled">Scheduled</option>
                <option value="Confirmed">Confirmed</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Object.entries(groupedByDate).map(([dt, list]) => (
            <div key={dt} className="card p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                <span className="font-semibold text-sky-700 dark:text-sky-400">{dt}</span>
                <Badge variant="blue">{list.length} appts</Badge>
              </div>
              <div className="space-y-2">
                {list.map((a) => (
                  <div key={a.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>{a.start_time} – {a.end_time}</span>
                      <Badge>{a.status}</Badge>
                    </div>
                    <p className="mt-1 font-medium text-slate-900 dark:text-white">{a.patient_name}</p>
                    <p className="text-slate-500">{a.doctor_name} • {a.department_name}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={bookOpen || Boolean(reschedApt)} onClose={() => { setBookOpen(false); setReschedApt(null); }} title={reschedApt ? `Reschedule ${reschedApt.appointment_code}` : 'Book New Appointment'}>
        <form onSubmit={reschedApt ? handleReschedule : handleBook} className="space-y-4">
          {!reschedApt && (
            <div>
              <label className="block text-xs font-medium mb-1">Patient *</label>
              <select required value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} className="input-field">
                <option value="">Select patient...</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.patient_code} — {p.first_name} {p.last_name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Doctor *</label>
              <select required value={form.doctorId} onChange={(e) => setForm({ ...form, doctorId: e.target.value, startTime: '' })} className="input-field">
                <option value="">Select doctor...</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.full_name} ({d.department_name})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Appointment Date *</label>
              <input type="date" required value={form.appointmentDate} onChange={(e) => setForm({ ...form, appointmentDate: e.target.value, startTime: '' })} className="input-field" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">Available Time Slots *</label>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-44 overflow-y-auto p-1">
              {slots.map((s) => (
                <button
                  key={s.startTime}
                  type="button"
                  disabled={s.booked}
                  onClick={() => setForm({ ...form, startTime: s.startTime, endTime: s.endTime })}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                    s.booked
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 line-through cursor-not-allowed'
                      : form.startTime === s.startTime
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'border-slate-200 dark:border-slate-700 hover:border-sky-500'
                  }`}
                >
                  {s.startTime}
                </button>
              ))}
            </div>
          </div>

          {!reschedApt && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Type</label>
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="input-field">
                  <option>OPD</option>
                  <option>Follow-up</option>
                  <option>Consultation</option>
                  <option>Emergency</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Reason / Complaint</label>
                <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="input-field" />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setBookOpen(false); setReschedApt(null); }} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">{reschedApt ? 'Confirm Reschedule' : 'Book Appointment'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
