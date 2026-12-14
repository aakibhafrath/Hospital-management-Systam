import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, Lock, Mail, ShieldCheck, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import api from '../services/api';

export default function LoginPage() {
  const { login, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('superadmin@medcore.com');
  const [password, setPassword] = useState('Admin@123');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [demoRoles, setDemoRoles] = useState([]);

  useEffect(() => {
    if (user) navigate('/');
  }, [user, navigate]);

  useEffect(() => {
    api
      .get('/auth/demo-roles')
      .then((res) => setDemoRoles(res.data.accounts || []))
      .catch(() => {});
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const loggedIn = await login(email, password);
      toast.success(`Welcome back, ${loggedIn.fullName}`);
      navigate('/');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-sky-50 via-white to-teal-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 p-4">
      <div className="grid w-full max-w-5xl grid-cols-1 lg:grid-cols-12 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="lg:col-span-5 bg-gradient-to-br from-sky-700 via-sky-600 to-teal-600 p-8 text-white flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center">
                <Activity className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight">MedCore HMS</h1>
                <p className="text-xs text-sky-100">Enterprise Hospital Management</p>
              </div>
            </div>

            <h2 className="mt-10 text-2xl font-bold leading-snug">
              Unified Clinical, Operational & Financial Care Platform
            </h2>
            <p className="mt-3 text-sm text-sky-100 leading-relaxed">
              Role-based access across OPD, IPD, Emergency Triage, Pharmacy, Laboratory, Billing, HR, Inventory & Analytics.
            </p>
          </div>

          <div className="mt-8 rounded-2xl bg-white/10 backdrop-blur p-4 text-xs space-y-2 border border-white/20">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="w-4 h-4 text-teal-200" />
              <span>Security & Privacy Enforced</span>
            </div>
            <p className="text-sky-100">
              JWT session tokens, bcrypt password hashing, AES-256-GCM encrypted PII, and full audit trail.
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 p-8 lg:p-10">
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Sign in to MedCore</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Enter your hospital credentials or pick a role profile below.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input-field !pl-10"
                  placeholder="name@medcore.com"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-field !pl-10 !pr-10"
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 focus:outline-none"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
              {submitting ? 'Signing in...' : 'Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {demoRoles.length > 0 && (
            <div className="mt-7 pt-6 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                Quick-Fill Demo Role Accounts (Password: <code className="text-sky-600">Admin@123</code>)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {demoRoles
                  .filter((d, i, arr) => arr.findIndex((x) => x.role_slug === d.role_slug) === i)
                  .map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => {
                        setEmail(acc.email);
                        setPassword('Admin@123');
                      }}
                      className={`rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                        email === acc.email
                          ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <p className="font-semibold truncate">{acc.role_name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{acc.email}</p>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
