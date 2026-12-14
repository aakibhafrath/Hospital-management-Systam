import { NavLink } from 'react-router-dom';
import {
  Activity,
  LayoutDashboard,
  Users,
  Stethoscope,
  CalendarClock,
  ClipboardList,
  BedDouble,
  Building2,
  Siren,
  Pill,
  FlaskConical,
  Receipt,
  Wallet,
  UserCog,
  Package,
  Network,
  BarChart3,
  Bell,
  Settings,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, module: 'dashboard' },
  { to: '/patients', label: 'Patients', icon: Users, module: 'patients' },
  { to: '/doctors', label: 'Doctors', icon: Stethoscope, module: 'doctors' },
  { to: '/appointments', label: 'Appointments', icon: CalendarClock, module: 'appointments' },
  { to: '/opd', label: 'OPD Queue', icon: ClipboardList, module: 'opd' },
  { to: '/ipd', label: 'IPD Admissions', icon: BedDouble, module: 'ipd' },
  { to: '/beds', label: 'Beds & Wards', icon: Building2, module: 'beds' },
  { to: '/emergency', label: 'Emergency / ER', icon: Siren, module: 'emergency' },
  { to: '/pharmacy', label: 'Pharmacy', icon: Pill, module: 'pharmacy' },
  { to: '/laboratory', label: 'Laboratory', icon: FlaskConical, module: 'laboratory' },
  { to: '/billing', label: 'Billing & Payments', icon: Receipt, module: 'billing' },
  { to: '/finance', label: 'Finance & P&L', icon: Wallet, module: 'finance' },
  { to: '/hr', label: 'Staff & HR', icon: UserCog, module: 'hr' },
  { to: '/inventory', label: 'Inventory', icon: Package, module: 'inventory' },
  { to: '/departments', label: 'Departments', icon: Network, module: 'departments' },
  { to: '/reports', label: 'Reports & Export', icon: BarChart3, module: 'reports' },
  { to: '/notifications', label: 'Notifications', icon: Bell, module: 'notifications' },
  { to: '/settings', label: 'Settings', icon: Settings, module: 'settings' },
];

export default function Sidebar({ mobileOpen, setMobileOpen }) {
  const { can, user } = useAuth();
  const { settings } = useSettings();

  const visibleItems = NAV_ITEMS.filter((item) => can(item.module, 'read'));

  const content = (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 w-64">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          {settings?.logo_url ? (
            <img src={settings.logo_url} alt="Logo" className="w-9 h-9 rounded-lg object-cover shrink-0" />
          ) : (
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-600 to-teal-500 flex items-center justify-center text-white shadow-sm shrink-0">
              <Activity className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {settings?.hospital_name?.split(' ')[0] || 'MedCore'} HMS
            </p>
            <p className="text-[11px] font-medium text-teal-600 dark:text-teal-400 truncate">
              {user?.roleName}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? 'bg-gradient-to-r from-sky-600 to-teal-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-800 hover:text-sky-700 dark:hover:text-sky-300'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-500 dark:text-slate-400">
        <p className="font-medium text-slate-700 dark:text-slate-200 truncate">{user?.fullName}</p>
        <p className="truncate">{user?.email}</p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{content}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10">{content}</div>
        </div>
      )}
    </>
  );
}
