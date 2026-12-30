import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import type { ToastMessage } from '../types/map';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
  isDark?: boolean;
}

export default function ToastContainer({ toasts, onDismiss, isDark = false }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[1500] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-md pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const iconMap = {
          success: <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />,
          warning: <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />,
          error: <XCircle className="w-5 h-5 text-rose-500 shrink-0" />,
          info: <Info className="w-5 h-5 text-blue-500 shrink-0" />,
        };

        const role = toast.type === 'error' || toast.type === 'warning' ? 'alert' : 'status';

        return (
          <div
            key={toast.id}
            role={role}
            className={`pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl shadow-lg backdrop-blur-md border animate-slide-down ${
              isDark
                ? 'bg-slate-900/95 text-slate-100 border-slate-700/80'
                : 'bg-white/95 text-slate-800 border-slate-200/90'
            }`}
          >
            <div className="mt-0.5">{iconMap[toast.type]}</div>
            <p className="text-sm leading-snug flex-1 font-medium">{toast.message}</p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className={`p-1 rounded-lg transition-colors shrink-0 ${
                isDark
                  ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
              }`}
              aria-label="Đóng thông báo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
