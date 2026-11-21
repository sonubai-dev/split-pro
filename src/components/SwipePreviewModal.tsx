import React, { useState, useEffect } from 'react';
import { X, ChevronLeft, ChevronRight, Download, Smartphone, Sparkles, Check } from 'lucide-react';
import { PanelSlice, LoadedImage } from '../types';

interface SwipePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  panels: PanelSlice[];
  sourceImage: LoadedImage;
  onDownloadAll: () => void;
}

export const SwipePreviewModal: React.FC<SwipePreviewModalProps> = ({
  isOpen,
  onClose,
  panels,
  sourceImage,
  onDownloadAll,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === 'ArrowLeft') {
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowRight') {
        setCurrentIndex((prev) => Math.min(panels.length - 1, prev + 1));
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, panels.length, onClose]);

  if (!isOpen || panels.length === 0) return null;

  const currentPanel = panels[currentIndex];

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in select-none">
      <div className="relative w-full max-w-md bg-[#0F131C] border border-slate-800 rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800/80 bg-slate-900/60">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#E05D26]" />
            <span className="text-xs font-bold text-white tracking-wide uppercase">
              Instagram Carousel Swipe Preview
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mock Phone Body */}
        <div className="p-4 sm:p-6 flex-1 flex flex-col items-center justify-center gap-4 overflow-y-auto">
          {/* Simulated Instagram Post Frame */}
          <div className="w-full max-w-[320px] rounded-2xl bg-black border border-slate-800/90 overflow-hidden shadow-lg flex flex-col">
            {/* Mock Instagram Header */}
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/60 bg-[#0B0E14]">
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-full bg-gradient-to-tr from-amber-500 to-[#E05D26] p-0.5">
                  <div className="w-full h-full rounded-full bg-black flex items-center justify-center text-[8px] font-bold text-white">
                    V
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-white">vistaro.studio</span>
              </div>
              <span className="text-[10px] font-mono text-[#E05D26] font-bold">
                {currentIndex + 1} / {panels.length}
              </span>
            </div>

            {/* Slide Image Preview Container */}
            <div className="relative aspect-[4/5] bg-slate-950 flex items-center justify-center overflow-hidden group">
              {currentPanel?.dataUrl ? (
                <img
                  src={currentPanel.dataUrl}
                  alt={currentPanel.name || `Slide ${currentIndex + 1}`}
                  className="w-full h-full object-cover transition-transform duration-300"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-slate-500 text-xs">
                  <div className="w-6 h-6 border-2 border-[#E05D26] border-t-transparent rounded-full animate-spin" />
                  <span>Loading Panel {currentIndex + 1}...</span>
                </div>
              )}

              {/* Navigation Arrows */}
              {currentIndex > 0 && (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((p) => p - 1)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/70 hover:bg-black/90 text-white flex items-center justify-center transition-all cursor-pointer backdrop-blur-xs"
                  title="Previous Slide"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}

              {currentIndex < panels.length - 1 && (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((p) => p + 1)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/70 hover:bg-black/90 text-white flex items-center justify-center transition-all cursor-pointer backdrop-blur-xs"
                  title="Next Slide"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}

              {/* Seamless Cut Boundary Indicators */}
              <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-[9px] font-mono text-emerald-400 font-bold border border-emerald-500/30">
                Seamless Cut {currentIndex + 1}
              </div>
            </div>

            {/* Mock Instagram Footer Dot Carousel Indicators */}
            <div className="flex items-center justify-center gap-1.5 py-2.5 bg-[#0B0E14]">
              {panels.map((_, i) => (
                <span
                  key={i}
                  onClick={() => setCurrentIndex(i)}
                  className={`cursor-pointer transition-all rounded-full ${
                    i === currentIndex
                      ? 'w-4 h-1.5 bg-[#E05D26]'
                      : 'w-1.5 h-1.5 bg-slate-700 hover:bg-slate-500'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Alignment Quality Note */}
          <div className="flex items-center gap-2 text-[11px] text-slate-400 bg-slate-900/60 px-3 py-2 rounded-xl border border-slate-800 w-full text-center justify-center">
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Mathematical sub-pixel alignment guarantees continuous feed swipe.</span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-800/80 bg-slate-900/60 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span className="font-mono text-white font-bold">{panels.length}</span>
            <span>Total Slides</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Done
            </button>
            <button
              type="button"
              onClick={() => {
                onDownloadAll();
                onClose();
              }}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold text-white bg-[#E05D26] hover:bg-[#C94E1B] transition-all cursor-pointer shadow-xs active:scale-95"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download ZIP</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};