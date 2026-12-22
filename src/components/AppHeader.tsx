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
  Film,
  MoreHorizontal,
  ArrowRight,
  Key,
  LayoutGrid,
  ExternalLink,
  Smartphone,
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
  currentView?: 'home' | 'slicer' | 'video' | 'misscall';
  onNavigate?: (view: 'home' | 'slicer' | 'video' | 'misscall') => void;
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

  const scrollToSection = (sectionId: string) => {
    if (currentView !== 'home' && onNavigate) {
      onNavigate('home');
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[#E5EFEA] dark:border-[#10B981]/20 bg-white/95 dark:bg-[#07221B]/95 backdrop-blur-md text-[#031A14] dark:text-[#F4F9F6] select-none transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-13 flex items-center justify-between gap-3">
        {/* Left: Emerald Grid-Slice Brand Mark */}
        <div
          id="app-logo-brand"
          onClick={() => (onNavigate ? onNavigate('home') : onGoHome?.())}
          className="flex items-center gap-2.5 cursor-pointer group shrink-0"
        >
          <div className="w-7 h-7 bg-[#062C22] dark:bg-[#00E676] text-[#00E676] dark:text-[#041812] rounded-lg flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
            <LayoutGrid className="w-4 h-4" />
          </div>
          <span className="text-[15px] font-extrabold tracking-[-0.03em] text-[#062C22] dark:text-[#F4F9F6]">
            VistaroAI
          </span>
        </div>

        {/* Center: Clean Global Links */}
        {onNavigate && (
          <nav className="hidden md:flex items-center gap-1 text-xs font-medium text-[#4A6B5E] dark:text-[#8FB0A3]">
            <button
              type="button"
              onClick={() => onNavigate('slicer')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                currentView === 'slicer'
                  ? 'bg-[#062C22] text-[#F4F9F6] dark:bg-[#00E676]/15 dark:text-[#00E676] font-semibold'
                  : 'hover:text-[#062C22] dark:hover:text-[#F4F9F6] hover:bg-[#062C22]/5 dark:hover:bg-white/5'
              }`}
            >
              Slicer
            </button>
            <button
              type="button"
              onClick={() => onNavigate('video')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                currentView === 'video'
                  ? 'bg-[#062C22] text-[#F4F9F6] dark:bg-[#00E676]/15 dark:text-[#00E676] font-semibold'
                  : 'hover:text-[#062C22] dark:hover:text-[#F4F9F6] hover:bg-[#062C22]/5 dark:hover:bg-white/5'
              }`}
            >
              Motion Studio
            </button>
            <button
              type="button"
              onClick={() => onNavigate('misscall')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                currentView === 'misscall'
                  ? 'bg-[#062C22] text-[#F4F9F6] dark:bg-[#00E676]/15 dark:text-[#00E676] font-semibold'
                  : 'hover:text-[#062C22] dark:hover:text-[#F4F9F6] hover:bg-[#062C22]/5 dark:hover:bg-white/5'
              }`}
            >
              MissCall App
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="px-3 py-1.5 rounded-lg hover:text-[#062C22] dark:hover:text-[#F4F9F6] hover:bg-[#062C22]/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('faq')}
              className="px-3 py-1.5 rounded-lg hover:text-[#062C22] dark:hover:text-[#F4F9F6] hover:bg-[#062C22]/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              FAQ
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('contact')}
              className="px-3 py-1.5 rounded-lg hover:text-[#062C22] dark:hover:text-[#F4F9F6] hover:bg-[#062C22]/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              Contact
            </button>
          </nav>
        )}

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {currentView === 'home' && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('slicer')}
              className="px-3.5 py-1.5 rounded-full bg-[#00E676] hover:bg-[#10B981] text-[#031A14] text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shadow-[0_4px_14px_rgba(0,230,118,0.4)]"
            >
              <span>Open Slicer</span>
              <ArrowRight className="w-3.5 h-3.5 hidden sm:inline" />
            </button>
          )}

          {hasImage && (
            <button
              id="btn-header-new-image"
              type="button"
              onClick={onNewImage}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#062C22] dark:text-[#F4F9F6] bg-white dark:bg-[#041812] border border-[#D9EAE2] dark:border-[#10B981]/25 hover:border-[#10B981] transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              title="Load a new image"
            >
              <PlusCircle className="w-3.5 h-3.5 text-[#10B981]" />
              <span className="hidden sm:inline">New Image</span>
            </button>
          )}

          {/* Overflow Utilities Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsUtilitiesMenuOpen(!isUtilitiesMenuOpen)}
              className="p-1.5 rounded-lg text-[#4A6B5E] dark:text-[#8FB0A3] hover:text-[#062C22] dark:hover:text-white hover:bg-[#062C22]/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
              title="Tools & Utilities"
              aria-label="Tools and Utilities"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {isUtilitiesMenuOpen && (
              <div
                onClick={() => setIsUtilitiesMenuOpen(false)}
                className="absolute right-0 mt-2 w-52 bg-white dark:bg-[#07221B] rounded-xl shadow-editorial border border-[#D9EAE2] dark:border-[#10B981]/25 p-1.5 z-50 text-xs"
              >
                {onOpenRecentExports && (
                  <button
                    type="button"
                    onClick={onOpenRecentExports}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[#062C22] dark:text-[#F4F9F6] hover:bg-[#F4F9F6] dark:hover:bg-[#041812] transition-colors cursor-pointer font-medium"
                  >
                    <History className="w-3.5 h-3.5 text-[#10B981]" />
                    <span>Recent Exports</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenShortcuts}
                  className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[#062C22] dark:text-[#F4F9F6] hover:bg-[#F4F9F6] dark:hover:bg-[#041812] transition-colors cursor-pointer font-medium"
                >
                  <Keyboard className="w-3.5 h-3.5 text-[#4A6B5E] dark:text-[#8FB0A3]" />
                  <span>Keyboard Shortcuts</span>
                </button>

                {onOpenApiKeys && (
                  <button
                    type="button"
                    onClick={onOpenApiKeys}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[#062C22] dark:text-[#F4F9F6] hover:bg-[#F4F9F6] dark:hover:bg-[#041812] transition-colors cursor-pointer font-medium"
                  >
                    <Key className="w-3.5 h-3.5 text-[#10B981]" />
                    <span>AI Integrations &amp; API Keys</span>
                  </button>
                )}

                <a
                  href="https://github.com/sonubai-dev/split-pro/releases/latest/download/vistaro-android.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[#062C22] dark:text-[#F4F9F6] hover:bg-[#F4F9F6] dark:hover:bg-[#041812] transition-colors cursor-pointer font-medium"
                >
                  <span className="flex items-center gap-2">
                    <Smartphone className="w-3.5 h-3.5 text-[#10B981]" />
                    <span>Android App (.APK)</span>
                  </span>
                  <ExternalLink className="w-3 h-3 text-[#10B981]" />
                </a>

                <a
                  href="https://zellonai.online/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[#062C22] dark:text-[#F4F9F6] hover:bg-[#F4F9F6] dark:hover:bg-[#041812] transition-colors cursor-pointer font-medium"
                >
                  <span>ZellonAI (Review SaaS)</span>
                  <ExternalLink className="w-3 h-3 text-[#10B981]" />
                </a>

                {canInstall && (
                  <button
                    type="button"
                    onClick={promptInstall}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[#10B981] hover:bg-[#10B981]/10 transition-colors cursor-pointer font-semibold"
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
            className="p-1.5 rounded-lg text-[#4A6B5E] dark:text-[#8FB0A3] hover:text-[#062C22] dark:hover:text-white hover:bg-[#062C22]/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#FFD400]" />
            ) : (
              <Moon className="w-4 h-4 text-[#062C22]" />
            )}
          </button>

          {/* User Auth */}
          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                className="flex items-center p-0.5 rounded-full hover:ring-2 hover:ring-[#10B981]/50 transition-all cursor-pointer"
                title={user.displayName || user.email || 'User Account'}
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Avatar'}
                    className="w-6 h-6 rounded-full object-cover border border-[#D9EAE2] dark:border-[#10B981]/30"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-[#062C22] dark:bg-[#00E676] text-[#F4F9F6] dark:text-[#041812] font-bold text-[10px] flex items-center justify-center">
                    {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </div>
                )}
              </button>

              {isUserMenuOpen && (
                <div
                  onClick={() => setIsUserMenuOpen(false)}
                  className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#07221B] rounded-xl shadow-editorial border border-[#D9EAE2] dark:border-[#10B981]/25 p-2 z-50 text-xs"
                >
                  <div className="px-3 py-2 border-b border-[#D9EAE2] dark:border-[#10B981]/15">
                    <p className="font-semibold text-[#062C22] dark:text-white truncate">
                      {user.displayName || 'Creator'}
                    </p>
                    <p className="text-[11px] text-[#4A6B5E] dark:text-[#8FB0A3] truncate">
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
                      className="w-full flex items-center gap-2 px-3 py-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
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
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#062C22] dark:text-[#F4F9F6] hover:bg-[#062C22]/5 dark:hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <UserIcon className="w-3.5 h-3.5 text-[#10B981]" />
                <span className="hidden sm:inline">Sign In</span>
              </button>
            )
          )}

          {/* Mobile Menu Toggle */}
          {onNavigate && (
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="md:hidden p-1.5 rounded-lg text-[#4A6B5E] dark:text-[#8FB0A3] hover:text-[#062C22] dark:hover:text-white cursor-pointer"
              aria-label="Toggle Mobile Menu"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          )}
        </div>
      </div>

      {/* Mobile Dropdown Drawer */}
      {isMobileMenuOpen && onNavigate && (
        <div className="md:hidden border-t border-[#D9EAE2] dark:border-[#10B981]/20 bg-[#F4F9F6] dark:bg-[#07221B] px-4 py-3 space-y-1.5 text-xs">
          <button
            type="button"
            onClick={() => {
              onNavigate('slicer');
              setIsMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-semibold text-[#062C22] dark:text-[#F4F9F6] hover:bg-white dark:hover:bg-[#041812] cursor-pointer"
          >
            <Scissors className="w-4 h-4 text-[#10B981]" />
            <span>Grid Slicer Studio</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('video');
              setIsMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-semibold text-[#062C22] dark:text-[#F4F9F6] hover:bg-white dark:hover:bg-[#041812] cursor-pointer"
          >
            <Film className="w-4 h-4 text-[#10B981]" />
            <span>Motion Reel Studio</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('misscall');
              setIsMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-semibold text-[#062C22] dark:text-[#F4F9F6] hover:bg-white dark:hover:bg-[#041812] cursor-pointer"
          >
            <Smartphone className="w-4 h-4 text-[#10B981]" />
            <span>MissCall Assistant App</span>
          </button>
        </div>
      )}
    </header>
  );
};
