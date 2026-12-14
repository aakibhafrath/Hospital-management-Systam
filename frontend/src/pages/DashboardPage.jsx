import { useEffect, useState } from 'react';
import {
  Users,
  Stethoscope,
  UserCog,
  CalendarClock,
  BedDouble,
  Bed,
  DollarSign,
  TrendingUp,
  FileWarning,
  Siren,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import api from '../services/api';
import { useSettings } from '../context/SettingsContext';
import StatCard from '../components/ui/StatCard';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

const PIE_COLORS = ['#0284c7', '#0d9488', '#f59e0b', '#e11d48', '#6366f1'];

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const { formatMoney } = useSettings();

  useEffect(() => {
    api
      .get('/dashboard')
      .then((res) => setData(res.data))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingSpinner label="Loading hospital dashboard..." />;
  if (!data) return null;

  const { kpis, charts, recentActivities, upcomingAppointments, notifications } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Executive Clinical Dashboard</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Real-time operational metrics, bed occupancy, financials, and clinical activity
          </p>
        </div>
        {(kpis.lowStockMedicines > 0 || kpis.expiredMedicines > 0) && (
          <div className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/50 px-3.5 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Pharmacy Alerts: {kpis.lowStockMedicines} low stock, {kpis.expiredMedicines} expired
            </span>
          </div>
        )}
      </div>

      {/* 10 Required Dashboard KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard title="Total Patients" value={kpis.totalPatients} icon={Users} color="sky" subtitle="Active EHR records" />
        <StatCard title="Total Doctors" value={kpis.totalDoctors} icon={Stethoscope} color="teal" subtitle="Credentialed physicians" />
        <StatCard title="Total Staff" value={kpis.totalStaff} icon={UserCog} color="indigo" subtitle="Active workforce" />
        <StatCard
          title="Total Appointments"
          value={kpis.totalAppointments}
          icon={CalendarClock}
          color="sky"
          subtitle={`${kpis.todayAppointments} scheduled today`}
        />
        <StatCard title="Emergency Patients" value={kpis.emergencyPatients} icon={Siren} color="rose" subtitle="Active ER triage cases" />
        <StatCard
          title="Available Beds"
          value={kpis.availableBeds}
          icon={BedDouble}
          color="emerald"
          subtitle={`Out of ${kpis.totalBeds} total beds`}
        />
        <StatCard title="Occupied Beds" value={kpis.occupiedBeds} icon={Bed} color="amber" subtitle="Active inpatient beds" />
        <StatCard title="Today's Revenue" value={formatMoney(kpis.todayRevenue)} icon={DollarSign} color="teal" subtitle="Collected today" />
        <StatCard title="Monthly Revenue" value={formatMoney(kpis.monthlyRevenue)} icon={TrendingUp} color="emerald" subtitle="Current month income" />
        <StatCard
          title="Pending Bills"
          value={kpis.pendingBillsCount}
          icon={FileWarning}
          color="rose"
          subtitle={`Due: ${formatMoney(kpis.pendingBillsAmount)}`}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="card p-5 lg:col-span-2">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
            Revenue vs Expense Trend
          </h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.revenueSeries}>
                <defs>
                  <linearGradient id="incGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0284c7" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#0284c7" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="expGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#e11d48" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#e11d48" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Area type="monotone" dataKey="income" name="Income" stroke="#0284c7" fill="url(#incGrad)" strokeWidth={2} />
                <Area type="monotone" dataKey="expense" name="Expense" stroke="#e11d48" fill="url(#expGrad)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-4">Bed Status Breakdown</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={charts.bedBreakdown} dataKey="count" nameKey="status" cx="50%" cy="50%" innerRadius={55} outerRadius={85} paddingAngle={3}>
                  {charts.bedBreakdown.map((_, idx) => (
                    <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card p-5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
            Department Activity (Appointments & Active IPD)
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.departmentDistribution.slice(0, 7)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="appointments" name="Appointments" fill="#0284c7" radius={[4, 4, 0, 0]} />
                <Bar dataKey="admissions" name="Active IPD" fill="#0d9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
            Recent Appointments
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {upcomingAppointments.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No recent appointments</p>
            ) : (
              upcomingAppointments.map((apt) => (
                <div key={apt.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {apt.patient_name}{' '}
                      <span className="text-xs text-slate-400">({apt.appointment_code})</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {apt.doctor_name} • {apt.department_name} • {apt.appointment_date} {apt.start_time}
                    </p>
                  </div>
                  <Badge>{apt.status}</Badge>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Activities & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card p-5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
            <Clock className="w-4 h-4 text-sky-600" />
            Recent System & Clinical Activity
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
            {recentActivities.map((act) => (
              <div key={act.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{act.action}</span>{' '}
                  <span className="text-slate-500">in {act.module}</span>
                  <p className="text-slate-400">By {act.user_email} ({act.user_role})</p>
                </div>
                <span className="text-slate-400 shrink-0">{String(act.created_at).slice(0, 16)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-3">
            Latest Notifications & Alerts
          </h3>
          <div className="space-y-2.5 max-h-72 overflow-y-auto">
            {notifications.map((n) => (
              <div
                key={n.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/60 dark:bg-slate-800/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">{n.title}</p>
                  <Badge variant={n.type === 'Emergency' || n.type === 'Medicine Expiry' ? 'red' : 'blue'}>{n.type}</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{n.message}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
