import React, { useState, useRef } from 'react';
import {
  Upload,
  Sparkles,
  ShieldCheck,
  Zap,
  FileText,
  FileArchive,
  Layers,
  Film,
  ChevronDown,
  ArrowRight,
  Scissors,
  Sliders,
  Check,
  Grid,
  Mail,
  Phone,
  MapPin,
  Building2,
  ExternalLink,
  Star,
  Smartphone,
  Download,
} from 'lucide-react';
import { Footer } from './Footer';

interface LandingPageProps {
  onGetStarted: () => void;
  onOpenSlicer: () => void;
  onOpenVideoStudio: () => void;
  onImageSelected?: (file: File) => void;
  onImagesSelected?: (files: File[]) => void;
  onSampleSelected?: (url: string, name: string) => void;
  onNavigate?: (view: 'home' | 'slicer' | 'video' | 'misscall') => void;
}

/**
 * Generates an instant 3x4 (12-panel) high-res AI grid sample SVG data URI
 * so first-time global visitors can test the slicer in 1 click without searching for a file.
 */
function buildSample3x4GridDataUrl(): string {
  const cols = 3;
  const rows = 4;
  const cellW = 400;
  const cellH = 400;
  const w = cols * cellW;
  const h = rows * cellH;
  const titles = [
    '01 • HOOK',
    '02 • PROBLEM',
    '03 • INSIGHT',
    '04 • WORKFLOW',
    '05 • PROMPT',
    '06 • LAYOUT',
    '07 • TRIMMING',
    '08 • CONTRAST',
    '09 • EXPORT',
    '10 • LINKEDIN',
    '11 • INSTAGRAM',
    '12 • CTA',
  ];
  const accents = ['#10B981', '#00E676', '#FFD400', '#34D399'];

  const cells = titles
    .map((label, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = c * cellW;
      const y = r * cellH;
      const accent = accents[idx % accents.length];
      return `
        <g transform="translate(${x}, ${y})">
          <rect x="0" y="0" width="${cellW}" height="${cellH}" fill="${idx % 2 === 0 ? '#062C22' : '#09382C'}" />
          <circle cx="200" cy="185" r="78" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-width="2" />
          <text x="200" y="192" fill="#F4F9F6" font-family="system-ui, sans-serif" font-size="22" font-weight="800" text-anchor="middle">${label}</text>
          <text x="200" y="232" fill="#8FB0A3" font-family="monospace" font-size="13" text-anchor="middle">400 × 400 px</text>
          <rect x="0.5" y="0.5" width="${cellW - 1}" height="${cellH - 1}" fill="none" stroke="rgba(16,185,129,0.25)" />
        </g>
      `;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${cells}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const FAQ_ITEMS = [
  {
    q: 'Are my Midjourney, ChatGPT, or client images uploaded to any server?',
    a: 'Never. All image slicing, border trimming, 8K upscaling, .ZIP packaging, and LinkedIn PDF generation run 100% locally in your browser using HTML5 Canvas and Web Workers.',
  },
  {
    q: 'Why slice a single 3×3 or 3×4 AI grid instead of generating individual slides?',
    a: 'Generating one master grid uses 1× AI credits while keeping typography, lighting, and character style 100% consistent across every slide. VistaroAI turns that single image into ready-to-post slides in seconds.',
  },
  {
    q: 'Can I remove thin white or black borders between AI-generated panels?',
    a: 'Yes. Use the Gutter / Gap Trim and Outer Margin Crop sliders in the Slicer Inspector to cleanly trim borders so every exported slide is edge-to-edge.',
  },
  {
    q: 'What export formats are supported for LinkedIn, Instagram, X, and Reels?',
    a: 'Export individual lossless PNGs, JPG/WebP, a batch .ZIP archive, a multi-page LinkedIn Carousel PDF, or send your panels straight into Motion Studio for MP4 video reels.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenSlicer,
  onOpenVideoStudio,
  onImageSelected,
  onImagesSelected,
  onSampleSelected,
  onNavigate,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) return;
    if (valid.length > 1 && onImagesSelected) {
      onImagesSelected(valid);
    } else if (onImageSelected) {
      onImageSelected(valid[0]);
    } else {
      onOpenSlicer();
    }
  };

  const handleTrySampleGrid = () => {
    const sampleUrl = buildSample3x4GridDataUrl();
    if (onSampleSelected) {
      onSampleSelected(sampleUrl, 'vistaro_sample_3x4_grid.svg');
    } else {
      onOpenSlicer();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#031A14] relative overflow-x-hidden">
      {/* Crisp bright architectural dot grid */}
      <div
        className="pointer-events-none absolute inset-0 bg-editorial-grid"
        style={{
          maskImage: 'radial-gradient(ellipse 85% 65% at 50% 0%, #000 60%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 85% 65% at 50% 0%, #000 60%, transparent 100%)',
        }}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <main className="relative z-10 flex-1">
        {/* HERO: Bright, Minimal, High-Contrast Dropzone */}
        <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-10 text-center space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F4FBF7] border border-[#10B981]/35 shadow-xs text-[11px] font-bold text-[#031A14]">
            <span className="w-2 h-2 rounded-full bg-[#00E676] shadow-[0_0_8px_#00E676]" />
            <span>Midjourney · ChatGPT · Flux · Ideogram</span>
            <span className="px-1.5 py-0.5 rounded bg-[#00E676] text-[#031A14] font-mono text-[9px] font-extrabold">
              100% FREE
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-[56px] font-extrabold tracking-[-0.035em] leading-[1.06] text-[#031A14] max-w-4xl mx-auto">
            Turn 1 AI Grid Image Into{' '}
            <span className="relative inline-block px-1.5 bg-[#00E676]/25 rounded-lg text-[#031A14]">
              Ready-to-Post Carousels
            </span>{' '}
            in Seconds.
          </h1>

          <p className="text-sm sm:text-base text-[#365549] max-w-xl mx-auto leading-relaxed">
            Slice any AI grid cleanly and export lossless PNG, .ZIP, LinkedIn PDF, or Motion Reels—100% in your browser.
          </p>

          {/* Bright Elevated Hero Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`mt-5 max-w-3xl mx-auto rounded-3xl bg-white border-2 border-dashed p-6 sm:p-9 shadow-[0_24px_60px_-15px_rgba(16,185,129,0.18)] transition-all duration-300 ease-vistaro cursor-pointer ${
              isDragging
                ? 'border-[#00E676] bg-[#00E676]/5 scale-[1.01]'
                : 'border-[#10B981]/50 hover:border-[#00E676]'
            }`}
          >
            <div className="flex flex-col items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#00E676] text-[#031A14] flex items-center justify-center shadow-[0_8px_20px_rgba(0,230,118,0.35)]">
                <Upload className="w-5 h-5" />
              </div>

              <div className="space-y-1">
                <p className="text-base sm:text-lg font-extrabold text-[#031A14]">
                  Drop your AI grid or paste with{' '}
                  <kbd className="px-2 py-0.5 rounded-md bg-[#F4FBF7] border border-[#10B981]/35 font-mono text-xs text-[#031A14]">
                    Ctrl/Cmd + V
                  </kbd>
                </p>
              </div>

              <div
                className="flex flex-wrap items-center justify-center gap-2.5 pt-1"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-5 py-2.5 rounded-full bg-[#00E676] hover:bg-[#10B981] text-[#031A14] text-xs font-extrabold transition-all cursor-pointer flex items-center gap-2 shadow-[0_8px_24px_-4px_rgba(0,230,118,0.45)]"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>Upload Grid Image</span>
                </button>

                <button
                  type="button"
                  onClick={handleTrySampleGrid}
                  className="px-5 py-2.5 rounded-full bg-[#031A14] hover:bg-[#062C22] text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-2 shadow-sm"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#00E676]" />
                  <span>Try Sample 3×4 Grid</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenVideoStudio}
                  className="px-4 py-2.5 rounded-full bg-[#F4FBF7] hover:bg-[#00E676]/15 text-[#031A14] border border-[#D9EAE2] hover:border-[#10B981] text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <Film className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Motion Studio</span>
                </button>
              </div>
            </div>
          </div>

          {/* Crisp Trust Strip */}
          <div className="pt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-semibold text-[#365549]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
              Zero Server Uploads
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[#10B981]" />
              Lossless 8K Export
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-[#10B981]" />
              Zero Watermarks
            </span>
            <span className="inline-flex items-center gap-1.5">
              <FileArchive className="w-3.5 h-3.5 text-[#10B981]" />
              Instant PDF &amp; .ZIP
            </span>
          </div>
        </section>

        {/* HOW IT WORKS: 3-Step Visual Strip */}
        <section id="how-it-works" className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="text-center mb-8 space-y-2">
            <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#10B981]">
              How It Works
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-[-0.03em] text-[#062C22]">
              From 1 Master Sheet to Ready Carousel in 3 Steps
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                step: '01',
                title: '1. Paste 1 Grid',
                desc: 'Drop or Cmd/Ctrl+V any Midjourney 2×2, Flux 3×3, or ChatGPT 3×4 carousel sheet.',
                icon: Upload,
              },
              {
                step: '02',
                title: '2. Auto-Slice & Trim',
                desc: 'Snap electric mint cut-lines automatically and trim thin white/black gutters in 1 click.',
                icon: Sliders,
              },
              {
                step: '03',
                title: '3. Export Carousel',
                desc: 'Download numbered PNGs, a .ZIP bundle, a LinkedIn PDF carousel, or animate a 60 FPS reel.',
                icon: FileText,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="group rounded-2xl bg-white border border-[#D9EAE2] p-6 shadow-editorial hover:-translate-y-1 hover:border-[#10B981] transition-all duration-300 ease-vistaro"
                >
                  <div className="flex items-center justify-between mb-4">
                    <div className="w-10 h-10 rounded-xl bg-[#F4F9F6] border border-[#D9EAE2] text-[#062C22] group-hover:bg-[#062C22] group-hover:text-[#00E676] flex items-center justify-center transition-colors">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="font-mono text-xs font-bold text-[#10B981]">{item.step}</span>
                  </div>
                  <h3 className="text-base font-bold text-[#062C22] mb-1.5">{item.title}</h3>
                  <p className="text-xs sm:text-sm text-[#4A6B5E] leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* GLOBAL USE-CASE BENTO GRID */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7">
            <div>
              <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#10B981]">
                Global Creator Workflows
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-[-0.03em] text-[#062C22] mt-1">
                Built for Every Visual Format
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenSlicer}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#062C22] hover:text-[#10B981] transition-colors cursor-pointer"
            >
              <span>Launch Slicer Studio</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                badge: 'PDF',
                title: 'LinkedIn PDF Carousels',
                desc: 'Export crisp multi-page PDF decks directly from a single AI sheet.',
                icon: FileText,
                action: onOpenSlicer,
              },
              {
                badge: '4:5',
                title: 'Instagram 4:5 Seamless Grids',
                desc: 'Zero white seams across swipeable multi-slide panoramas.',
                icon: Grid,
                action: onOpenSlicer,
              },
              {
                badge: '9:16',
                title: 'AI Video Storyboards',
                desc: 'Prep keyframes for Kling, Runway & Veo or animate reels locally.',
                icon: Film,
                action: onOpenVideoStudio,
              },
              {
                badge: '8K',
                title: 'Webtoon & Comic Panels',
                desc: 'Split vertical strips and manga grids with precision row/col ordering.',
                icon: Layers,
                action: onOpenSlicer,
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.title}
                  type="button"
                  onClick={card.action}
                  className="text-left group rounded-2xl bg-white border border-[#D9EAE2] p-5 shadow-editorial hover:border-[#10B981] hover:-translate-y-0.5 transition-all duration-300 ease-vistaro cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-9 h-9 rounded-xl bg-[#F4F9F6] border border-[#D9EAE2] text-[#062C22] group-hover:bg-[#10B981]/15 group-hover:text-[#062C22] flex items-center justify-center">
                      <Icon className="w-4 h-4 text-[#10B981]" />
                    </div>
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F4F9F6] border border-[#D9EAE2] text-[#062C22]">
                      {card.badge}
                    </span>
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#062C22] mb-1">{card.title}</h3>
                    <p className="text-xs text-[#4A6B5E] leading-relaxed">{card.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* CLEAN ACCORDION FAQ */}
        <section id="faq" className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
          <div className="text-center mb-7">
            <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#10B981]">
              FAQ
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-[-0.03em] text-[#062C22] mt-1">
              Common Questions
            </h2>
          </div>

          <div className="space-y-3">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl bg-white border border-[#D9EAE2] overflow-hidden transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="text-sm font-bold text-[#062C22]">{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#4A6B5E] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#10B981]' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-xs sm:text-sm text-[#4A6B5E] leading-relaxed border-t border-[#F4F9F6] pt-3">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* ANDROID APP DOWNLOAD SECTION */}
        <section id="android-app" className="max-w-4xl mx-auto px-4 sm:px-6 pb-8">
          <div className="rounded-3xl bg-[#062C22] text-[#F4F9F6] border border-[#10B981]/30 p-6 sm:p-8 shadow-editorial flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-lg">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#041812] border border-[#10B981]/30 text-[11px] font-bold text-[#00E676]">
                <Smartphone className="w-3.5 h-3.5" />
                <span>ANDROID APP (.APK)</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-[-0.03em]">
                Take VistaroAI Anywhere on Android
              </h2>
              <p className="text-xs sm:text-sm text-[#8FB0A3] leading-relaxed">
                Install the native Android APK built automatically via GitHub Actions. Slice AI grids,
                trim borders, and export carousels directly on your phone.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 shrink-0">
              <a
                href="https://github.com/sonubai-dev/split-pro/releases/latest/download/vistaro-android.apk"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#00E676] hover:bg-[#10B981] text-[#041812] text-xs font-bold transition-colors whitespace-nowrap shadow-md"
              >
                <Download className="w-4 h-4" />
                <span>Download Android (.APK)</span>
              </a>
              <a
                href="https://github.com/sonubai-dev/split-pro/releases"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#8FB0A3] hover:text-white transition-colors"
              >
                <span>View GitHub Releases</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </section>

        {/* COMPANY & CONTACT SECTION */}
        <section id="contact" className="max-w-4xl mx-auto px-4 sm:px-6 pb-14">
          <div className="rounded-3xl bg-white border border-[#D9EAE2] p-6 sm:p-8 shadow-editorial">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2 max-w-md">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F4F9F6] border border-[#D9EAE2] text-[11px] font-bold text-[#062C22]">
                  <Building2 className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Solita Solutions</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-[-0.03em] text-[#062C22]">
                  Contact &amp; Support
                </h2>
                <p className="text-xs sm:text-sm text-[#4A6B5E] leading-relaxed">
                  VistaroAI is developed and operated by Solita Solutions (makers of ZellonAI). Reach
                  out for support, agency partnerships, or custom creator workflows.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 shrink-0 text-xs">
                <a
                  href="mailto:help.solita@gmail.com"
                  className="flex items-center gap-3 p-3.5 rounded-2xl bg-[#F4F9F6] border border-[#D9EAE2] hover:border-[#10B981] transition-colors"
                >
                  <div className="w-8 h-8 rounded-xl bg-[#062C22] text-[#00E676] flex items-center justify-center shrink-0">
                    <Mail className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-mono uppercase text-[#4A6B5E] block">Email</span>
                    <span className="font-bold text-[#062C22] truncate block">help.solita@gmail.com</span>
                  </div>
                </a>

                <a
                  href="tel:+919341718066"
                  className="flex items-center gap-3 p-3.5 rounded-2xl bg-[#F4F9F6] border border-[#D9EAE2] hover:border-[#10B981] transition-colors"
                >
                  <div className="w-8 h-8 rounded-xl bg-[#062C22] text-[#00E676] flex items-center justify-center shrink-0">
                    <Phone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-mono uppercase text-[#4A6B5E] block">
                      Phone / WhatsApp
                    </span>
                    <span className="font-bold text-[#062C22] block">+91 9341718066</span>
                  </div>
                </a>

                <div className="sm:col-span-2 flex items-center gap-3 p-3.5 rounded-2xl bg-[#F4F9F6] border border-[#D9EAE2]">
                  <div className="w-8 h-8 rounded-xl bg-white border border-[#D9EAE2] text-[#10B981] flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-mono uppercase text-[#4A6B5E] block">
                      Operating Location
                    </span>
                    <span className="font-semibold text-[#062C22]">
                      Solita Solutions · Gaya, Bihar 824232, India
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Solita Solutions SaaS Ecosystem — ZellonAI */}
            <div className="mt-6 pt-6 border-t border-[#D9EAE2] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#062C22] text-[#FFD400] flex items-center justify-center shrink-0">
                  <Star className="w-4 h-4 fill-current" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#062C22]">ZellonAI</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#F4F9F6] border border-[#D9EAE2] text-[10px] font-mono font-semibold text-[#10B981]">
                      SOLITA SAAS
                    </span>
                  </div>
                  <p className="text-xs text-[#4A6B5E] mt-0.5">
                    Customer Feedback &amp; Google Review Management — smart QR standees &amp; private complaint routing for local businesses.
                  </p>
                </div>
              </div>

              <a
                href="https://zellonai.online/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#062C22] hover:bg-[#10B981] text-[#F4F9F6] hover:text-[#041812] text-xs font-bold transition-colors shrink-0 whitespace-nowrap"
              >
                <span>Visit zellonai.online</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* Solita Solutions Android Utility — MissCall Assistant */}
            <div className="mt-5 pt-5 border-t border-[#D9EAE2] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#062C22] text-[#00E676] flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#062C22]">MissCall Assistant</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#F4F9F6] border border-[#D9EAE2] text-[10px] font-mono font-semibold text-[#10B981]">
                      ANDROID UTILITY • FREE LIFETIME
                    </span>
                  </div>
                  <p className="text-xs text-[#4A6B5E] mt-0.5">
                    Smart Native Telephony Follow-Up — auto-send polite carrier SIM SMS on missed customer calls with 2s/5s/10s delay safeguard and Dual-SIM routing.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate?.('misscall')}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#00E676] hover:bg-[#10B981] text-[#031A14] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Open App &amp; Simulator</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <a
                  href="/downloads/misscall-assistant.apk"
                  download="misscall-assistant.apk"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#062C22] hover:bg-[#10B981] text-[#F4F9F6] hover:text-[#041812] text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>APK (20.5 MB)</span>
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer onNavigate={onNavigate} />
    </div>
  );
};
