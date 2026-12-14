import { Loader2 } from 'lucide-react';

export default function LoadingSpinner({ label = 'Loading clinical data...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-500 dark:text-slate-400">
      <Loader2 className="w-8 h-8 animate-spin text-sky-600" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}
