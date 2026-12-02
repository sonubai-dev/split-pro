import React from 'react';
import { ShieldCheck } from 'lucide-react';

interface FooterProps {
  onNavigate?: (view: 'home' | 'slicer' | 'video') => void;
  onOpenAdminPanel?: () => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate, onOpenAdminPanel }) => {
  return (
    <footer
      id="app-footer"
      className="border-t border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA]/90 dark:bg-[#0A0A0A]/90 backdrop-blur-md py-8 px-4 sm:px-6 transition-colors"
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500 dark:text-zinc-400">
        {/* Brand & required attribution: VistaroAI by SOLITA SOLUTIONS */}
        <div id="footer-brand" className="flex items-center gap-3">
          <div className="w-6 h-6 rounded-md bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 flex items-center justify-center font-bold text-xs shadow-xs">
            V
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
              VistaroAI by SOLITA SOLUTIONS
            </span>
            <span className="hidden sm:inline text-zinc-300 dark:text-zinc-700">·</span>
            <span>All image & video processing 100% local in your browser</span>
          </div>
        </div>

        {/* Quick navigation links & Admin trigger */}
        <div className="flex items-center gap-4 flex-wrap justify-center sm:justify-end">
          {onNavigate && (
            <nav className="flex items-center gap-4 text-zinc-600 dark:text-zinc-400">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => onNavigate('slicer')}
                className="hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
              >
                Storyboard Slicer
              </button>
              <button
                type="button"
                onClick={() => onNavigate('video')}
                className="hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
              >
                Motion Video Studio
              </button>
            </nav>
          )}

          {/* Discreet Admin Control in Footer */}
          {onOpenAdminPanel && (
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline text-zinc-300 dark:text-zinc-700">|</span>
              <button
                id="btn-footer-admin"
                type="button"
                onClick={onOpenAdminPanel}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer border border-transparent hover:border-zinc-200 dark:hover:border-zinc-700 font-medium"
                title="Admin Control Console"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-sky-500" />
                <span>Admin</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </footer>
  );
};
