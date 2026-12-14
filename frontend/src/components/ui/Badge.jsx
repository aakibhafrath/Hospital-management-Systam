const VARIANT_CLASSES = {
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  blue: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  teal: 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-200 dark:border-teal-800',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  red: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  purple: 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300 border-violet-200 dark:border-violet-800',
};

export function statusVariant(status) {
  const s = String(status || '').toLowerCase();
  if (['paid', 'available', 'active', 'completed', 'approved', 'dispensed', 'reviewed', 'operational', 'present'].includes(s)) return 'green';
  if (['confirmed', 'scheduled', 'ordered', 'in progress', 'in consultation', 'sample collected', 'processing'].includes(s)) return 'blue';
  if (['partially paid', 'pending', 'waiting', 'cleaning', 'on leave', 'half-day', 'late'].includes(s)) return 'amber';
  if (['occupied', 'admitted', 'transferred', 'under treatment'].includes(s)) return 'teal';
  if (['unpaid', 'cancelled', 'rejected', 'expired', 'maintenance', 'inactive', 'archived', 'absent', 'out of service', 'refunded'].includes(s)) return 'red';
  return 'slate';
}

export default function Badge({ children, variant }) {
  const v = variant || statusVariant(children);
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${VARIANT_CLASSES[v] || VARIANT_CLASSES.slate}`}>
      {children}
    </span>
  );
}
