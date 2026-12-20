import React, { useState } from 'react';
import { usePwa } from '../lib/pwa';
import {
  Scissors,
  Moon,
  Sun,
  Keyboard,
  PlusCircle,
  Download,
  History,
  User as UserIcon,
  LogOut,
  Menu,
  X,
  Home,
  Film,
  MoreHorizontal,
  ArrowRight,
  Key,
} from 'lucide-react';

interface AppHeaderProps {
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  onOpenShortcuts: () => void;
  onOpenRecentExports?: () => void;
  hasImage: boolean;
  batchCount?: number;
  onNewImage: () => void;
  onExportAll?: () => void;
  onDownloadAllZip?: () => void;
  isExporting?: boolean;
  hasPanels: boolean;
  onGoHome?: () => void;
  currentView?: 'home' | 'slicer' | 'video';
  onNavigate?: (view: 'home' | 'slicer' | 'video') => void;
  user?: any;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
  onOpenApiKeys?: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  theme,
  toggleTheme,
  onOpenShortcuts,
  onOpenRecentExports,
  hasImage,
  onNewImage,
  onGoHome,
  currentView = 'home',
  onNavigate,
  user,
  onOpenAuth,
  onSignOut,
  onOpenApiKeys,
}) => {
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isUtilitiesMenuOpen, setIsUtilitiesMenuOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { canInstall, promptInstall } = usePwa();

  return (
    <header className="sticky top-0 z-40 w-full border-b border-zinc-200/80 dark:border-zinc-800/80 bg-[#FAFAFA]/90 dark:bg-[#0A0A0A]/90 backdrop-blur-md text-zinc-900 dark:text-zinc-100 select-none transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-4">
        {/* Left: Minimal Geometric Brand mark */}
        <div
          id="app-logo-brand"
          onClick={() => (onNavigate ? onNavigate('home') : onGoHome?.())}
          className="flex items-center gap-2 cursor-pointer group shrink-0"
        >
          <div className="w-6 h-6 bg-[#0B0E14] dark:bg-white text-white dark:text-[#0B0E14] rounded-md flex items-center justify-center font-bold text-xs shadow-2xs group-hover:scale-105 transition-transform tracking-tight">
            V
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-950 dark:text-white">
            Vistaro
          </span>
          <span className="hidden sm:inline text-[9px] font-mono tracking-wider text-[#E05D26] uppercase font-semibold">
            PRO
          </span>
        </div>

        {/* Center: Minimalist Pill Navigation */}
        {onNavigate && (
          <nav className="hidden md:flex items-center gap-0.5 p-0.5 rounded-full bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800/80 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
                currentView === 'home'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-2xs font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => onNavigate('slicer')}
              className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
                currentView === 'slicer'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-2xs font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              Slicer
            </button>
            <button
              type="button"
              onClick={() => onNavigate('video')}
              className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
                currentView === 'video'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-2xs font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              Motion Video
            </button>
          </nav>
        )}

        {/* Right Actions: Clean, Grouped & Minimal */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Studio Contextual Action if on Slicer */}
          {currentView === 'slicer' && hasImage && (
            <button
              id="btn-header-new-image"
              type="button"
              onClick={onNewImage}
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
              title="Add or upload another image"
            >
              <PlusCircle className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span className="hidden sm:inline">New Image</span>
            </button>
          )}

          {/* Primary CTA if on Landing Page */}
          {currentView === 'home' && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('slicer')}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold rounded-lg text-white bg-[#0284C7] hover:bg-[#0369A1] shadow-2xs transition-all cursor-pointer"
            >
              <span>Open Studio</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}

          {/* Utilities Dropdown Menu [ ··· ] */}
          <div className="relative">
            <button
              id="btn-header-utilities"
              type="button"
              onClick={() => setIsUtilitiesMenuOpen(!isUtilitiesMenuOpen)}
              aria-label="More tools & utilities"
              className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
              title="Utilities & Preferences"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {isUtilitiesMenuOpen && (
              <div
                onClick={() => setIsUtilitiesMenuOpen(false)}
                className="absolute right-0 mt-2 w-52 bg-white dark:bg-[#111827] rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 p-1.5 z-50 text-xs animate-in fade-in slide-in-from-top-1"
              >
                {/* Recent Exports */}
                {onOpenRecentExports && (
                  <button
                    type="button"
                    onClick={onOpenRecentExports}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer font-medium"
                  >
                    <History className="w-3.5 h-3.5 text-[#E05D26]" />
                    <span>Recent Exports</span>
                  </button>
                )}

                {/* Keyboard Shortcuts */}
                <button
                  type="button"
                  onClick={onOpenShortcuts}
                  className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer font-medium"
                >
                  <Keyboard className="w-3.5 h-3.5 text-slate-400" />
                  <span>Keyboard Shortcuts</span>
                </button>

                {onOpenApiKeys && (
                  <button
                    type="button"
                    onClick={onOpenApiKeys}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer font-medium"
                  >
                    <Key className="w-3.5 h-3.5 text-[#E05D26]" />
                    <span>MCP & API Keys</span>
                  </button>
                )}

                {/* PWA Install */}
                {canInstall && (
                  <button
                    type="button"
                    onClick={promptInstall}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[#E05D26] hover:bg-amber-500/10 transition-colors cursor-pointer font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Install App (PWA)</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Theme Toggle */}
          <button
            id="btn-header-theme"
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle Theme"
            className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
          </button>

          {/* User Auth Section */}
          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                className="flex items-center p-0.5 rounded-full hover:ring-2 hover:ring-slate-400/40 transition-all cursor-pointer"
                title={user.displayName || user.email || 'User Account'}
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Avatar'}
                    className="w-6 h-6 rounded-full object-cover border border-slate-300 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-[#0B0E14] dark:bg-white text-white dark:text-[#0B0E14] font-bold text-[10px] flex items-center justify-center">
                    {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </div>
                )}
              </button>

              {isUserMenuOpen && (
                <div
                  onClick={() => setIsUserMenuOpen(false)}
                  className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#111827] rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 p-2 z-50 text-xs animate-in fade-in slide-in-from-top-1"
                >
                  <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                      {user.displayName || 'Creator'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {user.email}
                    </p>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        onSignOut?.();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            onOpenAuth && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )
          )}

          {/* Mobile Navigation Toggle */}
          {onNavigate && (
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label="Toggle Mobile Menu"
              className="md:hidden p-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Mobile Navigation Dropdown */}
      {isMobileMenuOpen && onNavigate && (
        <div className="md:hidden border-t border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-[#0B0E14]/95 backdrop-blur-md px-4 py-3 space-y-1 animate-in fade-in slide-in-from-top-1 shadow-lg text-xs">
          {canInstall && (
            <button
              type="button"
              onClick={() => {
                promptInstall();
                setIsMobileMenuOpen(false);
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-white bg-[#E05D26] hover:bg-[#C94E1B] transition-all cursor-pointer shadow-xs mb-2"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Install Vistaro (PWA)</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onNavigate('home');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
              currentView === 'home'
                ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-950 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50'
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('slicer');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
              currentView === 'slicer'
                ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-950 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Storyboard Slicer</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('video');
              setIsMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
              currentView === 'video'
                ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-950 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Motion Video Studio</span>
          </button>
        </div>
      )}
    </header>
  );
};
