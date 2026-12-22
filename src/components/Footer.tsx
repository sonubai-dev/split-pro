import React from 'react';
import { LayoutGrid, Mail, Phone, MapPin, ExternalLink } from 'lucide-react';

interface FooterProps {
  onNavigate?: (view: 'home' | 'slicer' | 'video' | 'misscall') => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  return (
    <footer
      id="app-footer"
      className="border-t border-[#D9EAE2] dark:border-[#10B981]/20 bg-[#F4F9F6] dark:bg-[#041812] py-8 px-4 sm:px-6 transition-colors"
    >
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-5 text-xs text-[#4A6B5E] dark:text-[#8FB0A3]">
        {/* Brand & Company Attribution */}
        <div className="flex flex-col sm:flex-row items-center gap-3 text-center sm:text-left">
          <div id="footer-brand" className="flex items-center gap-2.5">
            <div className="w-6 h-6 rounded-md bg-[#062C22] dark:bg-[#00E676] text-[#00E676] dark:text-[#041812] flex items-center justify-center shadow-xs">
              <LayoutGrid className="w-3.5 h-3.5" />
            </div>
            <span className="font-semibold text-[#062C22] dark:text-[#F4F9F6]">
              VistaroAI by Solita Solutions
            </span>
          </div>

          <span className="hidden sm:inline opacity-40">•</span>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <a
              href="mailto:help.solita@gmail.com"
              className="inline-flex items-center gap-1 hover:text-[#062C22] dark:hover:text-[#00E676] transition-colors"
            >
              <Mail className="w-3 h-3 text-[#10B981]" />
              <span>help.solita@gmail.com</span>
            </a>
            <a
              href="tel:+919341718066"
              className="inline-flex items-center gap-1 hover:text-[#062C22] dark:hover:text-[#00E676] transition-colors"
            >
              <Phone className="w-3 h-3 text-[#10B981]" />
              <span>+91 9341718066</span>
            </a>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3 h-3 text-[#10B981]" />
              <span>Gaya, Bihar 824232, India</span>
            </span>
          </div>
        </div>

        {/* Navigation Links */}
        {onNavigate && (
          <nav className="flex items-center gap-5 flex-wrap justify-center md:justify-end shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="hover:text-[#062C22] dark:hover:text-[#00E676] transition-colors cursor-pointer"
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => onNavigate('slicer')}
              className="hover:text-[#062C22] dark:hover:text-[#00E676] transition-colors cursor-pointer"
            >
              Grid Slicer
            </button>
            <button
              type="button"
              onClick={() => onNavigate('video')}
              className="hover:text-[#062C22] dark:hover:text-[#00E676] transition-colors cursor-pointer"
            >
              Motion Studio
            </button>
            <a
              href="https://zellonai.online/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#10B981] hover:text-[#062C22] dark:hover:text-[#00E676] transition-colors"
            >
              <span>ZellonAI</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </nav>
        )}
      </div>
    </footer>
  );
};
