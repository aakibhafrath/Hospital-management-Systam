import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const remove = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message, type = 'success') => {
      const id = Date.now() + Math.random();
      setToasts((prev) => {
        if (prev.some((t) => t.message === message && t.type === type)) {
          return prev;
        }
        return [...prev.slice(-4), { id, message, type }];
      });
      setTimeout(() => remove(id), 4500);
    },
    [remove]
  );

  const success = useCallback((msg) => notify(msg, 'success'), [notify]);
  const error = useCallback((msg) => notify(msg, 'error'), [notify]);
  const info = useCallback((msg) => notify(msg, 'info'), [notify]);

  const value = useMemo(
    () => ({ notify, success, error, info }),
    [notify, success, error, info]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg text-sm font-medium transition-all ${
              t.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/90 dark:border-rose-800 dark:text-rose-200'
                : t.type === 'info'
                  ? 'bg-sky-50 border-sky-200 text-sky-800 dark:bg-sky-950/90 dark:border-sky-800 dark:text-sky-200'
                  : 'bg-teal-50 border-teal-200 text-teal-800 dark:bg-teal-950/90 dark:border-teal-800 dark:text-teal-200'
            }`}
          >
            {t.type === 'error' ? (
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            ) : t.type === 'info' ? (
              <Info className="w-5 h-5 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <span className="flex-1">{t.message}</span>
            <button onClick={() => remove(t.id)} className="opacity-70 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
