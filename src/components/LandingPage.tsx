import React, { useState, useRef } from 'react';
import {
  Scissors,
  Film,
  Upload,
  ShieldCheck,
  Zap,
  Check,
  ChevronRight,
  ArrowRight,
  Lock,
  Download,
  Sparkles,
  Smartphone,
  Palette,
  Play,
  RotateCcw,
} from 'lucide-react';
import { Footer } from './Footer';
import {
  getCyberpunkStoryboardSample,
  getSeamlessPanoramaSample,
  getWebtoonStripSample,
  getProfileGridSample,
} from '../lib/sampleArtGenerator';

interface LandingPageProps {
  onGetStarted: () => void;
  onOpenSlicer: () => void;
  onOpenVideoStudio: () => void;
  onImageSelected?: (file: File) => void;
  onImagesSelected?: (files: File[]) => void;
  onSampleSelected?: (url: string, name: string) => void;
  onNavigate?: (view: 'home' | 'dashboard' | 'slicer' | 'video') => void;
  onOpenAdminPanel?: () => void;
}

const FAQS = [
  {
    q: 'Does my image or artwork ever leave my computer?',
    a: 'No. Slicing, panel calculation, and 4K MP4 video rendering run 100% locally in your browser memory via HTML5 Canvas and WebCodecs. Nothing is ever uploaded to a remote server, making Vistaro safe for confidential client work and NDA projects.',
  },
  {
    q: 'How does an Instagram seamless swipe carousel work?',
    a: 'Drop any wide panorama or illustration into Vistaro. The slicer mathematically divides it into sequential 4:5 portrait panels with sub-pixel precision. When uploaded as a multi-photo post on Instagram, swiping between slides connects seamlessly with zero gaps or white bars.',
  },
  {
    q: 'Can comic and manga artists slice vertical webtoon strips?',
    a: 'Yes. In the Slicer, choose the Webtoon preset or use the intelligent border detector. It analyzes horizontal gutters between panels to automatically split 10,000px+ vertical scrolls into standard mobile chapter slices without cutting through dialogue bubbles.',
  },
  {
    q: 'How do I create motion videos with soundtrack?',
    a: 'Switch to Motion Video Studio. Add your artwork or multi-image slides, choose cinematic Ken Burns pan-and-zoom presets, attach an MP3 or WAV audio track, and export a crisp 60 FPS 4K MP4 video ready for Reels and TikTok directly in your browser.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onGetStarted,
  onOpenSlicer,
  onOpenVideoStudio,
  onImageSelected,
  onImagesSelected,
  onSampleSelected,
  onNavigate,
  onOpenAdminPanel,
}) => {
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const samplePanorama = getSeamlessPanoramaSample();

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      if (e.dataTransfer.files.length === 1 && onImageSelected) {
        onImageSelected(e.dataTransfer.files[0]);
      } else if (onImagesSelected) {
        onImagesSelected(Array.from(e.dataTransfer.files));
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      if (e.target.files.length === 1 && onImageSelected) {
        onImageSelected(e.target.files[0]);
      } else if (onImagesSelected) {
        onImagesSelected(Array.from(e.target.files));
      }
    }
  };

  const handleLoadSample = (type: 'carousel' | 'webtoon' | 'motion') => {
    if (type === 'motion') {
      onOpenVideoStudio();
      return;
    }
    const sample = type === 'carousel' ? getSeamlessPanoramaSample() : getWebtoonStripSample();
    if (onSampleSelected) {
      onSampleSelected(sample.url, sample.name);
    } else {
      onOpenSlicer();
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F6F2] dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100 transition-colors flex flex-col selection:bg-[#E05D26]/20 selection:text-[#E05D26]">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* =========================================================================
          HERO: 5-SECOND BENEFIT CLARITY
          ========================================================================= */}
      <section className="relative pt-12 sm:pt-16 pb-8 px-4 sm:px-6 max-w-5xl mx-auto w-full flex flex-col items-center text-center">
        {/* Instant Privacy & Quality Badge */}
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 dark:bg-amber-500/15 border border-amber-500/20 text-[#E05D26] text-xs font-semibold mb-5 shadow-2xs">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>The #1 Visual Tool • 100% In-Browser &amp; Private • Zero Cloud Uploads</span>
        </div>

        {/* Primary Benefit Headline */}
        <h1 className="text-3xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-slate-950 dark:text-white leading-[1.12] mb-4 max-w-4xl">
          The Best Tool for Visual Creators &amp; Businesses
        </h1>

        {/* Storyboard to Carousel & Reels Callout */}
        <p className="text-base sm:text-xl md:text-2xl font-bold text-[#E05D26] mb-3 max-w-3xl">
          Turn a single storyboard image into seamless carousels or viral reels.
        </p>

        {/* Human, Actionable Subtitle */}
        <p className="text-sm sm:text-base md:text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto leading-relaxed mb-8">
          No complex video editing or Photoshop required. Slice wide storyboards and panoramas into seamless Instagram swipe carousels, or animate them into cinematic 60 FPS 4K motion reels in seconds.
        </p>

        {/* Dual-Action Primary Dropzone & 1-Click Demo Trigger */}
        <div className="w-full max-w-2xl mb-10">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`p-6 sm:p-8 rounded-2xl border-2 border-dashed transition-all cursor-pointer text-center flex flex-col items-center justify-center gap-3 bg-white dark:bg-[#0F131C] ${
              isDragOver
                ? 'border-[#E05D26] bg-[#E05D26]/5 dark:bg-[#E05D26]/10 shadow-md'
                : 'border-slate-300 dark:border-slate-800 hover:border-[#E05D26] dark:hover:border-[#E05D26] shadow-xs'
            }`}
          >
            <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-[#E05D26] flex items-center justify-center">
              <Upload className="w-6 h-6" />
            </div>
            <div>
              <p className="text-base font-bold text-slate-950 dark:text-white">
                Drop your storyboard image here, or browse files
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Supports storyboards, panoramas, PNG, JPG, WebP up to 8K • 100% private in browser memory
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
              <span className="px-3.5 py-1.5 rounded-lg bg-[#E05D26] text-white text-xs font-semibold hover:bg-[#C94E1B] transition-colors pointer-events-none shadow-2xs">
                Select Local File
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleLoadSample('carousel');
                }}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:border-[#E05D26] transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#E05D26]" />
                <span>Try 1-Click Demo Art</span>
              </button>
            </div>
          </div>
        </div>

        {/* Trust Badges */}
        <div className="flex items-center justify-center gap-6 sm:gap-8 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
          <span className="flex items-center gap-1.5 font-medium">
            <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            100% Client-Side RAM
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            Sub-Pixel Zero Gaps
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <Play className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            Hardware WebCodecs 4K
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <Download className="w-3.5 h-3.5 text-[#E05D26]" />
            Instant Numbered ZIP
          </span>
        </div>
      </section>

      {/* =========================================================================
          LIVE INTERACTIVE DEMO: INSTAGRAM SEAMLESS SWIPE PREVIEW
          ========================================================================= */}
      <section className="px-4 sm:px-6 max-w-4xl mx-auto w-full mb-16">
        <div className="rounded-2xl border border-slate-300/80 dark:border-slate-800 bg-white dark:bg-[#0F131C] p-5 sm:p-7 shadow-xs">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <span className="text-xs font-bold text-slate-950 dark:text-white uppercase tracking-wider block">
                Live Seamless Carousel Demo
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Notice how the artwork connects seamlessly across all 3 slides without black lines or gaps.
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleLoadSample('carousel')}
              className="text-xs font-semibold text-[#E05D26] hover:text-[#C94E1B] flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>Open in Slicer</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 3-Slide Interactive Instagram Carousel Preview */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            {[1, 2, 3].map((slideNum, idx) => {
              const isActive = activeSlideIndex === idx;
              return (
                <div
                  key={slideNum}
                  onClick={() => setActiveSlideIndex(idx)}
                  className={`group relative rounded-xl overflow-hidden border-2 aspect-[4/5] bg-slate-900 cursor-pointer transition-all ${
                    isActive
                      ? 'border-[#E05D26] shadow-md scale-[1.01]'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                  }`}
                >
                  <div
                    className="absolute inset-0 bg-cover bg-no-repeat transition-transform duration-500"
                    style={{
                      backgroundImage:
                        'url("https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1920&q=80")',
                      backgroundPosition: `${idx * 50}% center`,
                    }}
                  />
                  <div className="absolute inset-0 bg-black/15 group-hover:bg-black/5 transition-colors" />

                  {/* Slide Pill Header */}
                  <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between pointer-events-none">
                    <span className="text-[10px] font-mono font-bold text-white bg-black/75 px-2 py-0.5 rounded backdrop-blur-xs">
                      Slide 0{slideNum} • 4:5
                    </span>
                    <span className="text-[9px] font-mono text-emerald-300 bg-black/75 px-1.5 py-0.5 rounded">
                      Seamless Cut
                    </span>
                  </div>

                  {/* Instagram Swipe Indicator at Bottom */}
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between pointer-events-none text-[10px] text-white/90 bg-black/60 backdrop-blur-xs px-2 py-1 rounded">
                    <span>{idx === 0 ? 'Start Swipe →' : idx === 1 ? '← Middle Flow →' : '← End Panorama'}</span>
                    <span className="font-mono text-[#E05D26] font-bold">1080×1350</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <Check className="w-4 h-4 text-emerald-500" />
              <span>Continuous edge alignment: followers experience a single uninterrupted painting.</span>
            </span>
            <button
              type="button"
              onClick={() => handleLoadSample('carousel')}
              className="px-3.5 py-1.5 rounded-lg bg-[#E05D26] text-white font-semibold hover:bg-[#C94E1B] transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <span>Slice This Panorama</span>
              <Scissors className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* =========================================================================
          3 CORE CAPABILITY COLUMNS (CLEAN & BREATHABLE)
          ========================================================================= */}
      <section className="py-12 px-4 sm:px-6 max-w-5xl mx-auto w-full border-t border-slate-200 dark:border-slate-800/80">
        <div className="mb-8 text-center sm:text-left">
          <span className="text-xs font-bold text-[#E05D26] uppercase tracking-wider block mb-1">
            Built for Visual Creators &amp; Businesses
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
            Turn single storyboard images into high-impact formats
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Column 1: Instagram Carousel */}
          <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F131C] flex flex-col justify-between shadow-2xs hover:border-[#E05D26]/40 transition-colors">
            <div>
              <div className="w-9 h-9 rounded-xl bg-pink-500/10 text-pink-600 dark:text-pink-400 flex items-center justify-center font-bold mb-3.5">
                <Smartphone className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-950 dark:text-white mb-2">
                01. Seamless Carousel
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
                Split panoramic photos and wide illustrations into 2–10 connected 4:5 slides. Followers swipe continuously with zero seams or awkward borders.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleLoadSample('carousel')}
              className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-bold text-[#E05D26] hover:text-[#C94E1B] flex items-center gap-1 cursor-pointer"
            >
              <span>Create Carousel</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Column 2: Webtoon & Comic Strips */}
          <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F131C] flex flex-col justify-between shadow-2xs hover:border-[#E05D26]/40 transition-colors">
            <div>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold mb-3.5">
                <Palette className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-950 dark:text-white mb-2">
                02. Webtoon & Manga Strip
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
                Automatic gutter detection scans horizontal panel gaps and slices 10,000px+ vertical scrolls into standard mobile heights without cutting through text.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleLoadSample('webtoon')}
              className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-bold text-[#E05D26] hover:text-[#C94E1B] flex items-center gap-1 cursor-pointer"
            >
              <span>Slice Comic Strip</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Column 3: 4K Motion Video */}
          <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F131C] flex flex-col justify-between shadow-2xs hover:border-[#E05D26]/40 transition-colors">
            <div>
              <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold mb-3.5">
                <Film className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-950 dark:text-white mb-2">
                03. 4K Motion Video
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
                Bring static art to life. Apply cinematic Ken Burns pan-and-zoom camera movements, sync an audio track, and render 60 FPS 4K MP4 reels via hardware WebCodecs.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenVideoStudio}
              className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-bold text-[#E05D26] hover:text-[#C94E1B] flex items-center gap-1 cursor-pointer"
            >
              <span>Open Video Studio</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* =========================================================================
          FAQ ACCORDION: 4 KEY QUESTIONS
          ========================================================================= */}
      <section className="py-12 px-4 sm:px-6 max-w-3xl mx-auto w-full border-t border-slate-200 dark:border-slate-800/80">
        <div className="text-center sm:text-left mb-6">
          <span className="text-xs font-bold text-[#E05D26] uppercase tracking-wider block mb-1">
            Questions Answered
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white tracking-tight">
            Frequently asked questions
          </h2>
        </div>

        <div className="space-y-2.5">
          {FAQS.map((faq, index) => {
            const isOpen = openFaq === index;
            return (
              <div
                key={index}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F131C] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : index)}
                  className="w-full p-4 text-left flex items-center justify-between font-bold text-xs sm:text-sm text-slate-900 dark:text-white hover:text-[#E05D26] dark:hover:text-[#E05D26] transition-colors cursor-pointer"
                >
                  <span>{faq.q}</span>
                  <ChevronRight
                    className={`w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0 ml-2 ${
                      isOpen ? 'rotate-90 text-[#E05D26]' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 pt-0 text-xs text-slate-600 dark:text-slate-400 leading-relaxed border-t border-slate-100 dark:border-slate-800/60">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* =========================================================================
          BOTTOM CALL TO ACTION
          ========================================================================= */}
      <section className="py-12 px-4 sm:px-6 max-w-4xl mx-auto w-full">
        <div className="rounded-2xl border border-slate-300/80 dark:border-slate-800 bg-white dark:bg-[#0F131C] p-8 sm:p-12 text-center shadow-xs">
          <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white mb-2">
            Ready to split your first artwork?
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto mb-6">
            Free forever, 100% in-browser, no account required.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenSlicer}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-[#E05D26] hover:bg-[#C94E1B] text-white shadow-2xs transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <Scissors className="w-4 h-4" />
              <span>Launch Slicer</span>
            </button>
            <button
              type="button"
              onClick={onOpenVideoStudio}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <Film className="w-4 h-4 text-[#E05D26]" />
              <span>Motion Video Studio</span>
            </button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <Footer onNavigate={onNavigate} onOpenAdminPanel={onOpenAdminPanel} />
    </div>
  );
};