import React from 'react';
import { RefreshCw, XCircle } from 'lucide-react';
import { ProcessingProgress } from '../types';

interface ProcessingModalProps {
  progress: ProcessingProgress;
  onCancel: () => void;
}

export const ProcessingModal: React.FC<ProcessingModalProps> = ({ progress, onCancel }) => {
  if (!progress.active) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#041812]/35 backdrop-blur-xs pointer-events-auto">
      <div className="w-full max-w-sm p-5 rounded-2xl bg-[#07221B]/95 border border-[#10B981]/30 text-[#F4F9F6] shadow-2xl backdrop-blur-xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#00E676]/15 text-[#00E676] flex items-center justify-center shrink-0">
              <RefreshCw className="w-4 h-4 animate-spin" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-sm text-[#F4F9F6] truncate">{progress.stage}</h3>
              <p className="text-[11px] font-mono text-[#8FB0A3]">
                {progress.current} / {progress.total} panels
              </p>
            </div>
          </div>
          <span className="font-mono font-bold text-base text-[#00E676] shrink-0">
            {progress.percentage}%
          </span>
        </div>

        {/* Electric Mint Progress Bar */}
        <div className="w-full h-2 rounded-full bg-[#041812] overflow-hidden border border-[#10B981]/20">
          <div
            className="h-full bg-[#00E676] transition-all duration-150 rounded-full shadow-[0_0_12px_rgba(0,230,118,0.5)]"
            style={{ width: `${progress.percentage}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#8FB0A3]">
          <span>100% client-side lossless slicing</span>
          {progress.cancellable && (
            <button
              type="button"
              onClick={onCancel}
              className="flex items-center gap-1 text-rose-400 hover:text-rose-300 font-medium transition-colors cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
