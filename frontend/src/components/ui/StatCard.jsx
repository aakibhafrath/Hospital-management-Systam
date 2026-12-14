export default function StatCard({ title, value, subtitle, icon: Icon, color = 'sky' }) {
  const colors = {
    sky: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400',
    teal: 'bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
    indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400',
  };

  return (
    <div className="card p-5 flex items-start justify-between gap-4 hover:shadow-md transition-shadow">
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">{title}</p>
        <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white truncate">{value}</p>
        {subtitle && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>}
      </div>
      {Icon && (
        <div className={`rounded-xl p-3 shrink-0 ${colors[color] || colors.sky}`}>
          <Icon className="w-5 h-5" />
        </div>
      )}
    </div>
  );
}
