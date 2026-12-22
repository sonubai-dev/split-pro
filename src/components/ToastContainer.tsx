import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { ToastMessage } from '../types';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onRemove: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onRemove }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 pointer-events-none max-w-[320px] w-full px-3 sm:px-0">
      {toasts.map((toast) => {
        const isSuccess = toast.type === 'success';
        const isError = toast.type === 'error';
        const isWarning = toast.type === 'warning';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-full shadow-lg border backdrop-blur-md text-xs transition-all animate-in fade-in slide-in-from-top-2 ${
              isSuccess
                ? 'bg-[#062C22]/95 text-[#F4F9F6] border-[#10B981]/50'
                : isError
                ? 'bg-[#2A0B12]/95 text-rose-50 border-rose-500/50'
                : isWarning
                ? 'bg-[#062C22]/95 text-[#F4F9F6] border-[#FFD400]/50'
                : 'bg-[#062C22]/95 text-[#F4F9F6] border-[#10B981]/30'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isSuccess && <CheckCircle2 className="w-3.5 h-3.5 text-[#00E676] shrink-0" />}
              {isError && <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
              {isWarning && <AlertCircle className="w-3.5 h-3.5 text-[#FFD400] shrink-0" />}
              {!isSuccess && !isError && !isWarning && (
                <Info className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
              )}

              <div className="min-w-0 truncate">
                <span className="font-semibold text-[#F4F9F6]">{toast.title}</span>
                {toast.description && (
                  <span className="text-[#8FB0A3] text-[11px] ml-1.5 hidden sm:inline">
                    {toast.description}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onRemove(toast.id)}
              aria-label="Dismiss notification"
              className="text-[#8FB0A3] hover:text-white p-0.5 shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
