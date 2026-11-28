import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  Film,
  Image as ImageIcon,
  Download,
  Upload,
  RefreshCw,
  Trash2,
  Zap,
  Check,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  Scissors,
} from 'lucide-react';
import {
  GenerationMode,
  AiModelChoice,
  CameraMotionType,
  CameraMotionCurve,
  AspectRatio,
  VideoResolution,
  VideoDuration,
  GenerationParams,
  GenerationJob,
} from '../types/generative';
import { generativeQueue } from '../services/queueEngine';
import { uploadAssetDirectToStorage } from '../lib/presignedUpload';
import { extractPosterFrameSafe } from '../lib/posterFrame';

interface GenerativeAiStudioProps {
  onBackToDashboard: () => void;
  onNavigate: (view: 'home' | 'dashboard' | 'slicer' | 'video' | 'gen-studio') => void;
  onToast: (title: string, desc?: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
  onImageForSlicer?: (file: File) => void;
  onVideoForMotionStudio?: (url: string) => void;
}

const STYLE_PRESETS = [
  { id: 'cinematic', label: 'Cinematic', promptSuffix: 'shot on 35mm film, cinematic lighting, shallow depth of field' },
  { id: 'photoreal', label: 'Realistic', promptSuffix: 'photorealistic, natural sunlight, crisp detail' },
  { id: 'cyberpunk', label: 'Neon', promptSuffix: 'neon glow, wet street reflections, high contrast' },
  { id: 'anime', label: 'Anime', promptSuffix: 'hand-drawn anime style, vibrant sky, clean linework' },
  { id: 'vhs', label: 'Vintage', promptSuffix: 'retro 90s film grain, warm analog color' },
  { id: 'octane', label: '3D Render', promptSuffix: 'clean 3D render, soft studio lighting, smooth motion' },
];

const CAMERA_PRESETS: { type: CameraMotionType; label: string }[] = [
  { type: 'dolly_in', label: 'Move in' },
  { type: 'dolly_out', label: 'Move back' },
  { type: 'pan_left', label: 'Pan left' },
  { type: 'pan_right', label: 'Pan right' },
  { type: 'tilt_up', label: 'Tilt up' },
  { type: 'tilt_down', label: 'Tilt down' },
  { type: 'orbit_360', label: 'Orbit' },
  { type: 'zoom_in', label: 'Zoom in' },
];

const PACE_OPTIONS: { value: CameraMotionCurve; label: string }[] = [
  { value: 'ease-in-out', label: 'Smooth' },
  { value: 'linear', label: 'Steady' },
  { value: 'explosive', label: 'Fast' },
  { value: 'slow-mo', label: 'Slow' },
];

const ASPECT_OPTIONS: { value: AspectRatio; label: string }[] = [
  { value: '16:9', label: 'Landscape (16:9)' },
  { value: '9:16', label: 'Vertical (9:16)' },
  { value: '1:1', label: 'Square (1:1)' },
];

function getFriendlyStatus(job: GenerationJob): string {
  switch (job.status) {
    case 'queued':
      return 'Waiting in line...';
    case 'initializing':
      return 'Preparing your scene...';
    case 'sampling':
      return 'Creating motion...';
    case 'upscaling':
      return 'Sharpening details...';
    case 'encoding':
      return 'Finishing video...';
    case 'completed':
      return 'Ready';
    case 'cancelled':
      return 'Cancelled';
    case 'failed':
      return 'Could not complete';
  }
}

export const GenerativeAiStudio: React.FC<GenerativeAiStudioProps> = ({
  onBackToDashboard,
  onNavigate,
  onToast,
  onImageForSlicer,
  onVideoForMotionStudio,
}) => {
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [credits, setCredits] = useState<number>(generativeQueue.getCredits());
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [isSimulationMode, setIsSimulationMode] = useState<boolean>(generativeQueue.isSimulationMode());

  // Core user-facing controls
  const [mode, setMode] = useState<GenerationMode>('text-to-video');
  const [prompt, setPrompt] = useState(
    'A sleek car driving through rainy city streets at night, soft neon reflections'
  );
  const [selectedStyle, setSelectedStyle] = useState('cinematic');
  const [cameraType, setCameraType] = useState<CameraMotionType>('dolly_in');
  const [cameraCurve, setCameraCurve] = useState<CameraMotionCurve>('ease-in-out');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [durationSec, setDurationSec] = useState<VideoDuration>(5);

  // Progressive disclosure: hidden under "More options"
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [negativePrompt, setNegativePrompt] = useState('blurry, low quality, watermark');
  const [model, setModel] = useState<AiModelChoice>('wan-2.1-ultra');
  const [resolution, setResolution] = useState<VideoResolution>('1080p');
  const [seed, setSeed] = useState(428190);

  // Starting image upload (Image-to-Video)
  const [referenceImageUrl, setReferenceImageUrl] = useState<string | null>(null);
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Preview state
  const [activeDisplayUrl, setActiveDisplayUrl] = useState<string | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const prevJobStatusesRef = useRef<Map<string, string>>(new Map());
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    activeJobIdRef.current = activeJobId;
  }, [activeJobId]);

  useEffect(() => {
    const unsubJobs = generativeQueue.subscribeJobs((updatedJobs) => {
      setJobs(updatedJobs);
      for (const job of updatedJobs) {
        const prevStatus = prevJobStatusesRef.current.get(job.id);
        if (prevStatus && prevStatus !== 'failed' && job.status === 'failed') {
          onToastRef.current(
            'Generation Failed',
            job.error || 'Could not complete video generation. Credits refunded.',
            'error'
          );
        }
        prevJobStatusesRef.current.set(job.id, job.status);
      }

      if (updatedJobs.length > 0 && !activeJobIdRef.current) {
        setActiveJobId(updatedJobs[0].id);
        if (updatedJobs[0].outputVideoUrl) {
          setActiveDisplayUrl(updatedJobs[0].outputVideoUrl);
        }
      }
    });
    const unsubCredits = generativeQueue.subscribeCredits((c) => setCredits(c));
    const unsubMode = generativeQueue.subscribeMode((sim) => setIsSimulationMode(sim));
    generativeQueue.checkApiHealth().catch(() => {});
    return () => {
      unsubJobs();
      unsubCredits();
      unsubMode();
    };
  }, []);

  const activeJob = jobs.find((j) => j.id === activeJobId) || jobs[0];

  useEffect(() => {
    if (activeJob?.status === 'completed' && activeJob.outputVideoUrl) {
      setActiveDisplayUrl(activeJob.outputVideoUrl);
    } else if (activeJob) {
      setActiveDisplayUrl(null);
    }
  }, [activeJob]);

  const handleKeyframeFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingAsset(true);
    setUploadPercent(0);
    try {
      const result = await uploadAssetDirectToStorage(file, file.name, {
        onProgress: (ev) => setUploadPercent(ev.percent),
      });
      setReferenceImageUrl(result.publicUrl);
      onToast('Image added', 'Your starting image is ready.', 'success');
    } catch (err: any) {
      onToast('Upload failed', err.message, 'error');
    } finally {
      setIsUploadingAsset(false);
    }
  };

  const handleGenerate = () => {
    if (!prompt.trim()) {
      onToast('Add a description', 'Describe what you want to create first.', 'warning');
      return;
    }

    if (mode === 'image-to-video' && !referenceImageUrl) {
      onToast('Add a starting image', 'Upload an image to animate it.', 'warning');
      return;
    }

    const styleObj = STYLE_PRESETS.find((s) => s.id === selectedStyle);
    const finalPrompt = styleObj ? `${prompt}, ${styleObj.promptSuffix}` : prompt;

    const params: GenerationParams = {
      prompt: finalPrompt,
      negativePrompt,
      mode,
      model,
      aspectRatio,
      durationSec,
      fps: 30,
      resolution,
      seed,
      cameraMotion: {
        type: cameraType,
        speed: 1.0,
        intensity: 1.0,
        curve: cameraCurve,
      },
      stylePreset: selectedStyle,
      referenceImageUrl: referenceImageUrl || undefined,
      motionStrength: 0.75,
    };

    const result = generativeQueue.submitJob(params);
    if (!result.success) {
      onToast('Could not start', result.error, 'error');
    } else {
      setActiveJobId(result.jobId!);
      onToast('Creating video', 'Your video is now being generated.', 'info');
    }
  };

  const handleCancelJob = (jobId: string) => {
    if (generativeQueue.cancelJob(jobId)) {
      onToast('Cancelled', 'Credits were returned to your balance.', 'info');
    }
  };

  const creditCost = durationSec === 10 ? 30 : 15;

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-[#0B0C0F] text-zinc-100">
      {/* Minimal Top Bar */}
      <div className="h-14 border-b border-zinc-800/80 px-4 sm:px-6 flex items-center justify-between bg-[#0E1014]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white px-2.5 py-1.5 rounded-lg hover:bg-zinc-800/60 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <div className="h-4 w-px bg-zinc-800" />
          <h1 className="text-sm font-semibold text-white">Video Studio</h1>
        </div>

        <div className="flex items-center gap-3">
          {isSimulationMode && (
            <span className="hidden sm:inline-flex items-center text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono">
              Simulation mode
            </span>
          )}
          <div className="flex bg-zinc-900 border border-zinc-800 p-0.5 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setMode('text-to-video')}
              className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                mode === 'text-to-video' ? 'bg-zinc-800 text-white font-medium' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              From text
            </button>
            <button
              type="button"
              onClick={() => setMode('image-to-video')}
              className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                mode === 'image-to-video' ? 'bg-zinc-800 text-white font-medium' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              From image
            </button>
          </div>

          <div className="flex items-center gap-2 px-3 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-xs">
            <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
            <span className="font-semibold text-white">{credits}</span>
            <button
              type="button"
              onClick={() => {
                generativeQueue.topUpCredits(100);
                onToast('Credits added', '+100 credits added to your balance.', 'success');
              }}
              className="ml-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 transition-colors cursor-pointer"
            >
              +100
            </button>
          </div>
        </div>
      </div>

      {/* Main Two-Column Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: Calm, Plain-Language Controls */}
        <div className="w-full lg:w-[400px] border-r border-zinc-800/80 bg-[#0E1014] overflow-y-auto p-5 space-y-6">
          {/* 1. Prompt */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-200">Describe your video</label>
              <button
                type="button"
                onClick={() =>
                  setPrompt((p) => `${p}, natural lighting, smooth cinematic movement`)
                }
                className="text-xs text-[#E05D26] hover:underline cursor-pointer flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                <span>Polish idea</span>
              </button>
            </div>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder="A calm ocean wave at golden hour..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-600 transition-colors resize-none"
            />
          </div>

          {/* Starting Image (only in From image mode) */}
          {mode === 'image-to-video' && (
            <div className="space-y-2">
              <label className="text-xs font-medium text-zinc-200 block">Starting image</label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleKeyframeFileSelect}
                className="hidden"
              />
              {!referenceImageUrl ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full border border-dashed border-zinc-700 hover:border-zinc-500 rounded-xl p-5 text-center cursor-pointer transition-colors bg-zinc-950/60"
                >
                  <Upload className="w-5 h-5 mx-auto text-zinc-400 mb-1.5" />
                  <span className="text-xs text-zinc-200 block">Choose an image</span>
                  <span className="text-[11px] text-zinc-500">PNG, JPG, or WebP</span>
                </button>
              ) : (
                <div className="relative rounded-xl overflow-hidden border border-zinc-800">
                  <img src={referenceImageUrl} alt="Starting frame" className="w-full h-32 object-cover" />
                  <button
                    type="button"
                    onClick={() => setReferenceImageUrl(null)}
                    className="absolute top-2 right-2 p-1.5 bg-black/70 hover:bg-red-600 text-white rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {isUploadingAsset && (
                <div className="w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden">
                  <div className="bg-[#E05D26] h-full transition-all" style={{ width: `${uploadPercent}%` }} />
                </div>
              )}
            </div>
          )}

          {/* 2. Look & Style */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-zinc-200 block">Look</label>
            <div className="grid grid-cols-3 gap-2">
              {STYLE_PRESETS.map((style) => (
                <button
                  key={style.id}
                  type="button"
                  onClick={() => setSelectedStyle(style.id)}
                  className={`px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer ${
                    selectedStyle === style.id
                      ? 'border-[#E05D26] bg-[#E05D26]/15 text-white font-medium'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {style.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Camera Movement */}
          <div className="space-y-2.5">
            <label className="text-xs font-medium text-zinc-200 block">Camera movement</label>
            <div className="grid grid-cols-4 gap-1.5">
              {CAMERA_PRESETS.map((cam) => (
                <button
                  key={cam.type}
                  type="button"
                  onClick={() => setCameraType(cam.type)}
                  className={`py-2 px-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                    cameraType === cam.type
                      ? 'border-[#E05D26] bg-[#E05D26] text-white font-medium'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {cam.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-zinc-400">Pace</span>
              <div className="flex gap-1">
                {PACE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCameraCurve(opt.value)}
                    className={`px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                      cameraCurve === opt.value
                        ? 'bg-zinc-800 text-white font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 4. Size & Length */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-200 block">Shape</label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-zinc-600"
              >
                {ASPECT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-200 block">Length</label>
              <div className="flex bg-zinc-950 border border-zinc-800 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setDurationSec(5)}
                  className={`flex-1 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                    durationSec === 5 ? 'bg-zinc-800 text-white font-medium' : 'text-zinc-400'
                  }`}
                >
                  5 sec
                </button>
                <button
                  type="button"
                  onClick={() => setDurationSec(10)}
                  className={`flex-1 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                    durationSec === 10 ? 'bg-zinc-800 text-white font-medium' : 'text-zinc-400'
                  }`}
                >
                  10 sec
                </button>
              </div>
            </div>
          </div>

          {/* Progressive Disclosure: More options */}
          <div className="border-t border-zinc-800/80 pt-3">
            <button
              type="button"
              onClick={() => setShowMoreOptions(!showMoreOptions)}
              className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center gap-1.5 cursor-pointer"
            >
              {showMoreOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>More options</span>
            </button>

            {showMoreOptions && (
              <div className="mt-3 space-y-3 bg-zinc-950/70 border border-zinc-800 rounded-xl p-3">
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">Things to avoid</label>
                  <input
                    type="text"
                    value={negativePrompt}
                    onChange={(e) => setNegativePrompt(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs text-zinc-400 block mb-1">Quality</label>
                    <select
                      value={resolution}
                      onChange={(e) => setResolution(e.target.value as VideoResolution)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200"
                    >
                      <option value="720p">Standard (720p)</option>
                      <option value="1080p">High (1080p)</option>
                      <option value="4k">Ultra (4K)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-zinc-400 block mb-1">Engine</label>
                    <select
                      value={model}
                      onChange={(e) => setModel(e.target.value as AiModelChoice)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200"
                    >
                      <option value="wan-2.1-ultra">Balanced</option>
                      <option value="kling-pro-v1.5">Smooth motion</option>
                      <option value="rendy-flow-fast">Fast draft</option>
                    </select>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-zinc-400">Variation number</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      value={seed}
                      onChange={(e) => setSeed(parseInt(e.target.value, 10) || 0)}
                      className="w-24 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-200"
                    />
                    <button
                      type="button"
                      onClick={() => setSeed(Math.floor(Math.random() * 900000) + 100000)}
                      className="p-1.5 rounded-lg border border-zinc-800 hover:bg-zinc-800 text-zinc-400 cursor-pointer"
                      title="Randomize"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Primary CTA */}
          <button
            type="button"
            onClick={handleGenerate}
            className="w-full py-3 rounded-xl bg-[#E05D26] hover:bg-[#C94E1B] text-white font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
          >
            <span>Create video</span>
            <span className="text-xs opacity-90">({creditCost} credits)</span>
          </button>
        </div>

        {/* Right: Uncluttered Preview & Simple History */}
        <div className="flex-1 flex flex-col bg-[#08090C] overflow-hidden">
          <div className="flex-1 flex flex-col items-center justify-center p-6 min-h-[340px]">
            {activeJob &&
            activeJob.status !== 'completed' &&
            activeJob.status !== 'failed' &&
            activeJob.status !== 'cancelled' ? (
              <div className="w-full max-w-md bg-zinc-900/80 border border-zinc-800 rounded-2xl p-6 text-center space-y-4">
                <div className="text-sm font-medium text-white">{getFriendlyStatus(activeJob)}</div>
                <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-[#E05D26] h-full transition-all duration-300"
                    style={{ width: `${activeJob.progress}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>{activeJob.progress}%</span>
                  <button
                    type="button"
                    onClick={() => handleCancelJob(activeJob.id)}
                    className="text-zinc-400 hover:text-white underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : activeJob?.status === 'failed' ? (
              <div className="w-full max-w-md bg-rose-950/30 border border-rose-500/30 rounded-2xl p-6 text-center space-y-3">
                <AlertCircle className="w-8 h-8 mx-auto text-rose-400" />
                <div className="text-sm font-medium text-white">Generation failed</div>
                <p className="text-xs text-rose-200/80">
                  {activeJob.error || 'Could not complete video generation. Credits were refunded.'}
                </p>
              </div>
            ) : activeDisplayUrl ? (
              <div className="w-full max-w-3xl flex flex-col items-center gap-4">
                <video
                  src={activeDisplayUrl}
                  controls
                  autoPlay
                  loop
                  className="max-h-[480px] w-auto rounded-2xl border border-zinc-800 bg-black"
                />
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <a
                    href={activeDisplayUrl}
                    download={`vistaro_video_${Date.now()}.mp4`}
                    className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white inline-flex items-center gap-2 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download video</span>
                  </a>
                  <button
                    type="button"
                    onClick={async () => {
                      const frame = await extractPosterFrameSafe(activeDisplayUrl);
                      if (frame) {
                        onImageForSlicer?.(frame);
                        onNavigate('slicer');
                      } else {
                        onToast(
                          'Frame Extraction Failed',
                          'Could not extract a frame from this video.',
                          'error'
                        );
                      }
                    }}
                    className="px-4 py-2 rounded-lg bg-[#E05D26]/15 hover:bg-[#E05D26]/25 border border-[#E05D26]/30 text-xs font-medium text-[#FF8A5B] inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    <span>Slice Frames</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onVideoForMotionStudio?.(activeDisplayUrl);
                      onNavigate('video');
                    }}
                    className="px-4 py-2 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-xs font-medium text-zinc-200 inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>Open in Motion Studio</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-center max-w-xs space-y-2 text-zinc-500">
                <Film className="w-8 h-8 mx-auto text-zinc-600" />
                <p className="text-sm font-medium text-zinc-300">Your video will appear here</p>
                <p className="text-xs text-zinc-500">
                  Describe your scene on the left and click Create video.
                </p>
              </div>
            )}
          </div>

          {/* Simple Recent Videos Strip */}
          {jobs.length > 0 && (
            <div className="border-t border-zinc-800/80 bg-[#0E1014] px-5 py-3">
              <div className="text-xs font-medium text-zinc-400 mb-2">Recent videos</div>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {jobs.map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => {
                      setActiveJobId(job.id);
                      if (job.outputVideoUrl) setActiveDisplayUrl(job.outputVideoUrl);
                    }}
                    className={`shrink-0 w-56 text-left p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center gap-2.5 ${
                      activeJobId === job.id
                        ? 'border-[#E05D26] bg-[#E05D26]/10'
                        : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700'
                    }`}
                  >
                    <div className="w-7 h-7 rounded-lg bg-zinc-900 flex items-center justify-center shrink-0">
                      {job.status === 'completed' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : job.status === 'failed' || job.status === 'cancelled' ? (
                        <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                      ) : (
                        <div className="w-3 h-3 border-2 border-[#E05D26] border-t-transparent rounded-full animate-spin" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs text-zinc-200 truncate">{job.params.prompt}</div>
                      <div className="text-[11px] text-zinc-500">{getFriendlyStatus(job)}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
