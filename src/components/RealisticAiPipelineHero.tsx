import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Layers,
  Smartphone,
  Check,
  Scissors,
  Film,
  Play,
  Pause,
  Volume2,
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  MoreHorizontal,
  Bot,
  Zap,
} from 'lucide-react';
import { getCoffeeBrandStoryboardSample } from '../lib/sampleArtGenerator';

interface RealisticAiPipelineHeroProps {
  onOpenSlicerWithSample?: (url: string, name: string) => void;
  onOpenVideoStudio?: () => void;
  onOpenSlicer?: () => void;
}

export const RealisticAiPipelineHero: React.FC<RealisticAiPipelineHeroProps> = ({
  onOpenSlicerWithSample,
  onOpenVideoStudio,
  onOpenSlicer,
}) => {
  const [activeTab, setActiveTab] = useState<'carousel' | 'reel'>('carousel');
  const [activeSlide, setActiveSlide] = useState(0); // 0, 1, 2
  const [isPlayingReel, setIsPlayingReel] = useState(true);
  const [reelPanPercent, setReelPanPercent] = useState(0);

  const sampleCoffee = getCoffeeBrandStoryboardSample();

  // Automatic smooth pan loop for Motion Reel mode
  useEffect(() => {
    if (!isPlayingReel || activeTab !== 'reel') return;

    let startTime = performance.now();
    let animId: number;

    const animateReel = (now: number) => {
      const elapsed = (now - startTime) / 1000;
      // Oscillate pan across the storyboard between 0% and 100% over 8 seconds
      const pan = (Math.sin(elapsed * 0.8) + 1) / 2;
      setReelPanPercent(pan);
      animId = requestAnimationFrame(animateReel);
    };

    animId = requestAnimationFrame(animateReel);
    return () => cancelAnimationFrame(animId);
  }, [isPlayingReel, activeTab]);

  const handleNextSlide = () => {
    setActiveSlide((prev) => (prev + 1) % 3);
  };

  const handlePrevSlide = () => {
    setActiveSlide((prev) => (prev - 1 + 3) % 3);
  };

  return (
    <div className="w-full rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#141414] shadow-xl overflow-hidden transition-colors">
      {/* ─── Top 3-Step Pipeline Bar ─── */}
      <div className="border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/80 dark:bg-[#111111] px-4 sm:px-6 py-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#0284C7] animate-pulse" />
            <span className="font-mono uppercase font-bold tracking-wider text-[#0284C7] dark:text-[#38BDF8] text-[11px]">
              HOW IT WORKS • 3-STEP VISUAL PIPELINE
            </span>
          </div>

          {/* Stepper Indicator */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[10px] sm:text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            <span className="flex items-center gap-1 text-zinc-900 dark:text-white font-semibold">
              <span className="w-4 h-4 rounded-full bg-[#0284C7] text-white flex items-center justify-center text-[10px] font-bold">
                1
              </span>
              <span>ChatGPT / AI Prompt</span>
            </span>
            <span>→</span>
            <span className="flex items-center gap-1 text-zinc-900 dark:text-white font-semibold">
              <span className="w-4 h-4 rounded-full bg-[#0284C7] text-white flex items-center justify-center text-[10px] font-bold">
                2
              </span>
              <span>Vistaro Auto-Slice</span>
            </span>
            <span>→</span>
            <span className="flex items-center gap-1 text-[#0284C7] dark:text-[#38BDF8] font-bold">
              <span className="w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-bold">
                3
              </span>
              <span>Viral Carousel &amp; Reel</span>
            </span>
          </div>
        </div>
      </div>

      {/* ─── Main Pipeline Visual Showcase Grid ─── */}
      <div className="p-4 sm:p-7 grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        {/* Left Column: Step 1 (AI Generation) & Step 2 (Vistaro Slicer) */}
        <div className="w-full space-y-5">
          {/* 1. The AI Prompt Card */}
          <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#18181B] relative shadow-2xs">
            <div className="flex items-center justify-between gap-2 mb-2 pb-2 border-b border-zinc-200 dark:border-zinc-800/80 text-xs">
              <div className="flex items-center gap-2 font-bold text-zinc-900 dark:text-white">
                <div className="w-5 h-5 rounded bg-emerald-600 text-white flex items-center justify-center text-[10px] font-mono">
                  AI
                </div>
                <span>ChatGPT / Midjourney Prompt</span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                <Check className="w-2.5 h-2.5" />
                <span>Single Image Output</span>
              </span>
            </div>

            <p className="text-xs text-zinc-700 dark:text-zinc-300 font-mono leading-relaxed bg-white dark:bg-black/30 p-2.5 rounded-xl border border-zinc-200/60 dark:border-zinc-800/60">
              &quot;Create an ultra-wide 3-panel minimalist coffee brand launch storyboard. Panel 1: Single-origin roast. Panel 2: Silky espresso extraction. Panel 3: Reserve package. Continuous warm crema stream flowing through all panels.&quot;
            </p>
          </div>

          {/* 2. The Single AI Storyboard & Vistaro Slicing Laser Lines */}
          <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#18181B] space-y-2.5 shadow-2xs">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                <Scissors className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                <span>Vistaro Auto-Panel Slicer in Action</span>
              </span>
              <span className="font-mono text-[10px] text-[#0284C7] dark:text-[#38BDF8] bg-sky-500/10 px-2 py-0.5 rounded-md font-bold">
                Auto-Detected: 3 Panels (4:5 Ratio)
              </span>
            </div>

            {/* Wide Storyboard Visual with Orange Slicing Cut Lines */}
            <div className="relative rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 aspect-[3240/1350] bg-black shadow-inner group">
              <img
                src={sampleCoffee.url}
                alt="Single AI Storyboard"
                className="w-full h-full object-cover"
              />

              {/* Laser Seam Line 1 (at 33.33%) */}
              <div className="absolute top-0 bottom-0 left-[33.33%] w-[2px] bg-[#0284C7] shadow-[0_0_12px_#0284C7]">
                <div className="absolute top-2 -left-2 bg-[#0284C7] text-white text-[8px] font-mono px-1 rounded font-bold shadow-xs">
                  CUT 1
                </div>
              </div>

              {/* Laser Seam Line 2 (at 66.66%) */}
              <div className="absolute top-0 bottom-0 left-[66.66%] w-[2px] bg-[#0284C7] shadow-[0_0_12px_#0284C7]">
                <div className="absolute top-2 -left-2 bg-[#0284C7] text-white text-[8px] font-mono px-1 rounded font-bold shadow-xs">
                  CUT 2
                </div>
              </div>

              {/* Panel Labels Overlay */}
              <div className="absolute bottom-2 left-2 text-[9px] font-mono font-bold text-white bg-black/75 px-1.5 py-0.5 rounded backdrop-blur-xs">
                Slide 01
              </div>
              <div className="absolute bottom-2 left-[36%] text-[9px] font-mono font-bold text-white bg-black/75 px-1.5 py-0.5 rounded backdrop-blur-xs">
                Slide 02
              </div>
              <div className="absolute bottom-2 left-[69%] text-[9px] font-mono font-bold text-white bg-black/75 px-1.5 py-0.5 rounded backdrop-blur-xs">
                Slide 03
              </div>
            </div>

            <div className="flex items-center justify-between pt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                <Check className="w-3.5 h-3.5" />
                <span>Lossless Sub-Pixel Slicing (Zero White Gaps)</span>
              </span>
              <span className="font-mono">3240 × 1350 → 3× (1080×1350)</span>
            </div>
          </div>

          {/* Quick Studio Trigger Button */}
          <div className="flex flex-col sm:flex-row items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                if (onOpenSlicerWithSample) {
                  onOpenSlicerWithSample(sampleCoffee.url, sampleCoffee.name);
                } else if (onOpenSlicer) {
                  onOpenSlicer();
                }
              }}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] transition-all cursor-pointer flex items-center justify-center gap-2 shadow-sm"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Slice This Coffee Storyboard in Studio</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Instant 1-click pre-loaded demo
            </span>
          </div>
        </div>

        {/* Right Column: Step 3 (The Interactive Smartphone Mockup) */}
        <div className="w-full flex flex-col items-center">
          {/* Format Mode Switcher Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 mb-4 w-full max-w-sm">
            <button
              type="button"
              onClick={() => setActiveTab('carousel')}
              className={`flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'carousel'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
              <span>Instagram Carousel</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('reel')}
              className={`flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'reel'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <Film className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
              <span>60 FPS Motion Reel</span>
            </button>
          </div>

          {/* ─── REALISTIC SMARTPHONE FRAME (iPhone Shell) ─── */}
          <div className="w-full max-w-[340px] sm:max-w-[360px] rounded-[44px] p-3 bg-gradient-to-b from-zinc-800 via-zinc-900 to-black shadow-2xl border-4 border-zinc-700/80 relative">
            {/* Screen Bezel & Dynamic Island */}
            <div className="rounded-[36px] bg-black overflow-hidden relative border border-zinc-800 text-white select-none">
              {/* Dynamic Island Notch */}
              <div className="h-6 w-full flex items-center justify-center pt-2 relative z-20">
                <div className="w-20 h-4 bg-black rounded-full flex items-center justify-end px-2 border border-zinc-900">
                  <div className="w-1.5 h-1.5 rounded-full bg-zinc-800" />
                </div>
              </div>

              {/* ────────── CONTENT A: INSTAGRAM CAROUSEL POST ────────── */}
              {activeTab === 'carousel' && (
                <div className="flex flex-col">
                  {/* Instagram Post Header */}
                  <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-900 text-xs">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-sky-500 to-[#0284C7] p-0.5 flex items-center justify-center">
                        <div className="w-full h-full rounded-full bg-black flex items-center justify-center text-[9px] font-bold">
                          S
                        </div>
                      </div>
                      <div>
                        <span className="font-bold text-[11px] block leading-tight">solita.coffee</span>
                        <span className="text-[9px] text-zinc-400 block leading-tight">Sponsored • Follow</span>
                      </div>
                    </div>
                    <MoreHorizontal className="w-4 h-4 text-zinc-400" />
                  </div>

                  {/* Interactive Swipeable Carousel Viewport (4:5 Aspect Ratio) */}
                  <div className="relative aspect-[4/5] bg-black overflow-hidden group">
                    {/* The 3 Slices Shift Horizontally */}
                    <div
                      className="absolute inset-0 flex transition-transform duration-300 ease-out"
                      style={{
                        transform: `translateX(-${activeSlide * (100 / 3)}%)`,
                        width: '300%',
                      }}
                    >
                      {[0, 1, 2].map((idx) => (
                        <div key={idx} className="w-1/3 h-full relative overflow-hidden bg-black">
                          <img
                            src={sampleCoffee.url}
                            alt={`Slide 0${idx + 1}`}
                            className="w-[300%] max-w-none h-full object-cover select-none pointer-events-none"
                            style={{
                              transform: `translateX(-${idx * 33.3333}%)`,
                            }}
                          />
                        </div>
                      ))}
                    </div>

                    {/* Slide Indicator Badge */}
                    <div className="absolute top-2.5 right-2.5 bg-black/75 backdrop-blur-xs px-2 py-0.5 rounded-full text-[10px] font-mono font-bold z-10">
                      {activeSlide + 1}/3
                    </div>

                    {/* Continuous Seam Banner Notice */}
                    <div className="absolute bottom-2 left-2 right-2 bg-black/75 backdrop-blur-xs px-2.5 py-1 rounded-xl text-[10px] text-sky-200 border border-sky-500/30 flex items-center justify-between z-10">
                      <span>Swipe connects seamlessly</span>
                      <span className="font-mono text-[#38BDF8] font-bold">Zero Gaps</span>
                    </div>

                    {/* Interactive Click Arrows for Testing */}
                    <button
                      type="button"
                      onClick={handlePrevSlide}
                      title="Previous Slide"
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/60 hover:bg-black/90 text-white flex items-center justify-center cursor-pointer transition-colors z-10"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNextSlide}
                      title="Next Slide"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/60 hover:bg-black/90 text-white flex items-center justify-center cursor-pointer transition-colors z-10"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Instagram Post Actions & Dots */}
                  <div className="p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                        <MessageCircle className="w-4 h-4" />
                        <Share2 className="w-4 h-4" />
                      </div>

                      {/* Pagination Dots */}
                      <div className="flex items-center gap-1">
                        {[0, 1, 2].map((dot) => (
                          <button
                            key={dot}
                            type="button"
                            onClick={() => setActiveSlide(dot)}
                            className={`w-1.5 h-1.5 rounded-full transition-all ${
                              activeSlide === dot ? 'bg-[#0284C7] w-3' : 'bg-zinc-600'
                            }`}
                          />
                        ))}
                      </div>

                      <Bookmark className="w-4 h-4" />
                    </div>

                    {/* Caption Preview */}
                    <div className="text-[11px] leading-tight">
                      <span className="font-bold mr-1">solita.coffee</span>
                      <span className="text-zinc-300">
                        Crafted from a single AI storyboard. Swipe across to see the seamless aroma flow...
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* ────────── CONTENT B: 60 FPS MOTION REEL ────────── */}
              {activeTab === 'reel' && (
                <div className="relative aspect-[9/16] bg-black overflow-hidden flex flex-col justify-between p-3">
                  {/* Dynamic Ken Burns Pan Background */}
                  <div className="absolute inset-0 overflow-hidden pointer-events-none">
                    <img
                      src={sampleCoffee.url}
                      alt="Reel Motion View"
                      className="h-full max-w-none object-cover select-none transition-transform duration-75"
                      style={{
                        width: '300%',
                        transform: `translateX(-${reelPanPercent * 66.666}%) scale(1.1)`,
                      }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/80" />
                  </div>

                  {/* Top Reel Navigation Bar */}
                  <div className="relative z-10 flex items-center justify-between text-xs pt-1">
                    <span className="font-bold text-sm tracking-wide">Reels</span>
                    <button
                      type="button"
                      onClick={() => setIsPlayingReel((prev) => !prev)}
                      className="px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-xs text-[10px] font-mono flex items-center gap-1 cursor-pointer"
                    >
                      {isPlayingReel ? <Pause className="w-3 h-3 text-[#38BDF8]" /> : <Play className="w-3 h-3 text-[#38BDF8]" />}
                      <span>{isPlayingReel ? '60 FPS Playing' : 'Paused'}</span>
                    </button>
                  </div>

                  {/* Right Side Social Engagement Column */}
                  <div className="relative z-10 self-end flex flex-col items-center gap-3 text-white text-[10px] pb-4">
                    <div className="flex flex-col items-center gap-0.5">
                      <div className="w-8 h-8 rounded-full bg-black/40 backdrop-blur-xs flex items-center justify-center">
                        <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                      </div>
                      <span>18.4K</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <div className="w-8 h-8 rounded-full bg-black/40 backdrop-blur-xs flex items-center justify-center">
                        <MessageCircle className="w-4 h-4" />
                      </div>
                      <span>429</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <div className="w-8 h-8 rounded-full bg-black/40 backdrop-blur-xs flex items-center justify-center">
                        <Share2 className="w-4 h-4" />
                      </div>
                      <span>Share</span>
                    </div>
                  </div>

                  {/* Bottom Creator & Audio Info */}
                  <div className="relative z-10 space-y-1 text-left">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-white text-black font-bold text-[10px] flex items-center justify-center">
                        S
                      </div>
                      <span className="font-bold text-xs">solita.coffee</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded border border-white/40">
                        Follow
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-200 line-clamp-1">
                      Rendered from a single storyboard via WebCodecs Ken Burns 4K.
                    </p>
                    <div className="flex items-center gap-1.5 text-[10px] text-sky-300 font-mono">
                      <Volume2 className="w-3 h-3" />
                      <span>♫ Solita Artisan Morning Roast • Original Sound</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
