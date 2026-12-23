import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Film,
  Play,
  Pause,
  Upload,
  Music,
  Plus,
  Trash2,
  Sparkles,
  Download,
  AlertTriangle,
  RotateCcw,
  Check,
  ChevronRight,
  Maximize2,
  Sliders,
  Type,
  ArrowLeft,
  X,
  Volume2,
  RefreshCw,
  Wand2,
  Layers,
  Flame,
  Droplets,
  Undo2,
  Redo2,
  History,
  ChevronLeft,
  Eye,
  Minimize2,
} from 'lucide-react';
import {
  VideoSettings,
  VideoPresetName,
  SlideItemConfig,
  SlideMotion,
  VisualEffectType,
  ColorGradeType,
  HookAnimationType,
  ReelVariationPreset,
  CaptionPosition,
  CaptionSize,
  RenderProgress,
  RenderResult,
  VideoAspectRatio,
  VideoResolution,
  VideoFps,
  VideoTransition,
  VideoEasing,
  VideoFitMode,
} from '../video/types';
import { analyzeAudioFileBeats, buildBeatAlignedSlideDurations } from '../video/beatSync';
import {
  runAutoDirector,
  synthesizeTransitionWhoosh,
  analyzeSlidePixels,
  SlideVisualProfile,
} from '../video/autoDirector';
import { generateRendyVariations, VIRAL_HOOK_TEMPLATES } from '../video/rendyVariations';
import { getDemoMotionStoryboardSpecs, svgDataUrlToBlob } from '../video/demoStoryboard';
import {
  SafeZonePlatform,
  getSafeZoneMargins,
  getPreviewContainerClasses,
  isCaptionInUnsafeZone,
} from '../video/safeZones';
import {
  HistoryStack,
  createHistoryStack,
  pushHistorySnapshot,
  undoHistorySnapshot,
  redoHistorySnapshot,
} from '../hooks/useMotionHistory';
import {
  MotionDraftSnapshot,
  saveMotionDraft,
  loadMotionDraft,
  clearMotionDraft,
} from '../video/draftStorage';
import { syncMotionDraftToCloud } from '../lib/firestoreService';
import {
  reorderArrayItem,
  getSlideStartTimesSec,
  getBeatMarkerPercentages,
  isEditableKeyboardTarget,
  collectUnusedBlobUrls,
} from '../video/timelineUtils';
import {
  StudioInspectorTabId,
  getStudioInspectorTabs,
} from '../video/studioTabs';
import {
  ExportQueueItem,
  computeEtaSeconds,
  upsertExportQueueItem,
} from '../video/exportQueue';
import { computeStudioStepReadiness } from '../video/studioGuidance';
import {
  VIDEO_PRESETS,
  getVideoDimensions,
  calculateTotalDuration,
  estimateVideoSizeBytes,
  prepareSlideBitmap,
  renderExactFrame,
  renderVideoExport,
  checkWebCodecsSupport,
  getCanvasPreviewModeLabel,
} from '../video/videoEngine';
import { PanelSlice, LoadedImage } from '../types';
import { formatBytes } from '../lib/imageEngine';
import { downloadBlob } from '../lib/exportUtils';
import { inferVideoAspectRatioFromPanels, buildHandoffSlideSpecs } from '../lib/motionHandoff';
import { Footer } from './Footer';

interface MediaSlide {
  id: string;
  name: string;
  srcUrl: string;
  blob?: Blob;
  width: number;
  height: number;
  motion: SlideMotion;
  visualEffect?: VisualEffectType;
  captionText?: string;
  captionPos?: CaptionPosition;
  captionSize?: CaptionSize;
  captionColor?: string;
  included: boolean;
}

interface MotionEditorSnapshot {
  slides: MediaSlide[];
  settings: VideoSettings;
}

interface MotionVideoStudioProps {
  onBackToDashboard: () => void;
  onNavigate: (view: 'home' | 'slicer' | 'video') => void;
  existingPanels?: PanelSlice[];
  handoffNonce?: number;
  initialVideoUrl?: string | null;
  onToast: (title: string, desc?: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
  onExportSuccess?: (info: { filename: string; count: number; mode?: string; resolution?: string }) => void;
  userId?: string | null;
}

export const MotionVideoStudio: React.FC<MotionVideoStudioProps> = ({
  onBackToDashboard,
  onNavigate,
  existingPanels = [],
  handoffNonce = 0,
  initialVideoUrl,
  onToast,
  onExportSuccess,
  userId,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animFrameRef = useRef<number | null>(null);
  const loadedInitialVideoRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialVideoUrl && loadedInitialVideoRef.current !== initialVideoUrl) {
      loadedInitialVideoRef.current = initialVideoUrl;
      onToast('Video Ready', 'AI-generated video loaded into Motion Studio.', 'success');
    }
  }, [initialVideoUrl, onToast]);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadedHandoffNonceRef = useRef<number>(existingPanels && existingPanels.length > 0 ? handoffNonce : 0);
  const trackedBlobUrlsRef = useRef<Set<string>>(new Set());
  const bitmapCacheRef = useRef<Map<string, ImageBitmap | HTMLCanvasElement>>(new Map());
  const historyDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Slides state
  const [slides, setSlides] = useState<MediaSlide[]>(() => {
    if (existingPanels && existingPanels.length > 0) {
      return buildHandoffSlideSpecs(existingPanels).map((spec) => ({
        ...spec,
        srcUrl: spec.blob ? URL.createObjectURL(spec.blob) : '',
      }));
    }
    return [];
  });

  // Selected slide index for inspector
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0);

  // Video settings state
  const [settings, setSettings] = useState<VideoSettings>(() => ({
    aspectRatio: inferVideoAspectRatioFromPanels(existingPanels),
    resolution: '1080p',
    fps: 30,
    durationPerSlide: 3,
    motionDefault: 'zoom_in',
    transition: 'fade',
    transitionDuration: 0.5,
    easing: 'ease-in-out',
    fitMode: 'cover',
    slides: [],
  }));

  useEffect(() => {
    if (handoffNonce > 0 && handoffNonce !== loadedHandoffNonceRef.current && existingPanels.length > 0) {
      loadedHandoffNonceRef.current = handoffNonce;
      const imported = buildHandoffSlideSpecs(existingPanels).map((spec) => ({
        ...spec,
        srcUrl: spec.blob ? URL.createObjectURL(spec.blob) : '',
      }));
      const inferredAspect = inferVideoAspectRatioFromPanels(existingPanels);
      const nextSettings: VideoSettings = { ...settings, aspectRatio: inferredAspect };
      if (historyDebounceRef.current) clearTimeout(historyDebounceRef.current);
      lastFingerprintRef.current = JSON.stringify({
        slides: imported.map((s) => s.id),
        aspectRatio: inferredAspect,
      });
      setHistoryStack(createHistoryStack<MotionEditorSnapshot>({ slides: imported, settings: nextSettings }));
      setSlides(imported);
      setSelectedSlideIndex(0);
      setSettings(nextSettings);
      onToast(
        'Sliced Panels Loaded',
        `Loaded ${imported.length} sliced panel(s) with ${inferredAspect} framing.`,
        'success'
      );
    }
  }, [handoffNonce, existingPanels, onToast]);

  // Playback state
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);

  // Render & export state
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [renderProgress, setRenderProgress] = useState<RenderProgress | null>(null);
  const [renderNotice, setRenderNotice] = useState<string | null>(null);

  // Cached slide bitmaps
  const [slideBitmaps, setSlideBitmaps] = useState<(ImageBitmap | HTMLCanvasElement)[]>([]);

  // Filter only included slides
  const activeSlides = slides.filter((s) => s.included);

  // Convert MediaSlide items to SlideItemConfig
  const slideConfigs: SlideItemConfig[] = activeSlides.map((s, idx) => ({
    id: s.id,
    panelIndex: idx,
    motion: s.motion,
    visualEffect: s.visualEffect,
    caption: s.captionText
      ? {
          text: s.captionText,
          position: s.captionPos || 'bottom',
          size: s.captionSize || 'medium',
          color: s.captionColor || '#ffffff',
        }
      : undefined,
    included: true,
  }));

  const totalDuration = calculateTotalDuration({ ...settings, slides: slideConfigs });
  const slideStartTimesSec = getSlideStartTimesSec({ ...settings, slides: slideConfigs });
  const beatMarkerPercents = getBeatMarkerPercentages(settings.audio?.beatTimesSec, totalDuration);
  const { width: targetWidth, height: targetHeight } = getVideoDimensions(
    settings.aspectRatio,
    settings.resolution
  );

  // Rendy 6-Reel Variations state
  const [variations, setVariations] = useState<ReelVariationPreset[]>([]);
  const [activeVariationId, setActiveVariationId] = useState<string | null>(null);
  const [safeZonePlatform, setSafeZonePlatform] = useState<SafeZonePlatform>('none');
  const [draggedSlideIndex, setDraggedSlideIndex] = useState<number | null>(null);
  const [compareOriginal, setCompareOriginal] = useState<boolean>(false);
  const [activeMobileTab, setActiveMobileTab] = useState<StudioInspectorTabId>('motion');
  const [exportQueue, setExportQueue] = useState<ExportQueueItem[]>([]);
  const [isQueueMinimized, setIsQueueMinimized] = useState<boolean>(false);

  const studioReadiness = computeStudioStepReadiness({
    slideCount: activeSlides.length,
    hasLookOrPreset: Boolean(
      activeVariationId ||
        (settings.colorGrade && settings.colorGrade !== 'none') ||
        (settings.visualEffect && settings.visualEffect !== 'none') ||
        settings.viralHook?.text
    ),
    hasAudio: Boolean(settings.audio),
    hasExported: exportQueue.some((j) => j.status === 'done'),
  });

  // Undo/Redo snapshot history & IndexedDB draft auto-save state
  const [historyStack, setHistoryStack] = useState<HistoryStack<MotionEditorSnapshot>>(() =>
    createHistoryStack<MotionEditorSnapshot>({ slides, settings })
  );
  const isRestoringHistoryRef = useRef<boolean>(false);
  const lastFingerprintRef = useRef<string>('');
  const [availableDraft, setAvailableDraft] = useState<MotionDraftSnapshot | null>(null);

  const computeSnapshotFingerprint = (sList: MediaSlide[], cfg: VideoSettings): string =>
    JSON.stringify({
      slides: sList.map((s) => ({
        id: s.id,
        name: s.name,
        motion: s.motion,
        visualEffect: s.visualEffect,
        captionText: s.captionText,
        captionPos: s.captionPos,
        captionSize: s.captionSize,
        captionColor: s.captionColor,
        included: s.included,
      })),
      settings: {
        aspectRatio: cfg.aspectRatio,
        resolution: cfg.resolution,
        fps: cfg.fps,
        durationPerSlide: cfg.durationPerSlide,
        transition: cfg.transition,
        transitionDuration: cfg.transitionDuration,
        easing: cfg.easing,
        fitMode: cfg.fitMode,
        colorGrade: cfg.colorGrade,
        visualEffect: cfg.visualEffect,
        viralHook: cfg.viralHook,
        beatSyncEnabled: cfg.beatSyncEnabled,
        beatPulseIntensity: cfg.beatPulseIntensity,
        slideDurationsSec: cfg.slideDurationsSec,
        audioName: cfg.audio?.name,
      },
    });

  // Record undoable snapshot & auto-save IndexedDB draft (debounced)
  useEffect(() => {
    const fp = computeSnapshotFingerprint(slides, settings);
    if (!lastFingerprintRef.current) {
      lastFingerprintRef.current = fp;
      setHistoryStack(createHistoryStack({ slides, settings }));
      return;
    }

    const timer = setTimeout(() => {
      historyDebounceRef.current = null;
      if (isRestoringHistoryRef.current) {
        isRestoringHistoryRef.current = false;
        lastFingerprintRef.current = fp;
      } else if (fp !== lastFingerprintRef.current) {
        lastFingerprintRef.current = fp;
        setHistoryStack((prev) => pushHistorySnapshot(prev, { slides, settings }));
      }

      if (slides.length > 0) {
        const { audio: audioCfg, slides: _s, ...serialSettings } = settings;
        const draftPayload: MotionDraftSnapshot = {
          version: 1,
          savedAt: Date.now(),
          settings: { ...serialSettings, audioName: audioCfg?.name },
          slides: slides.map((s) => ({
            id: s.id,
            name: s.name,
            width: s.width,
            height: s.height,
            motion: s.motion,
            visualEffect: s.visualEffect,
            captionText: s.captionText,
            captionPos: s.captionPos,
            captionSize: s.captionSize,
            captionColor: s.captionColor,
            included: s.included,
            blob: s.blob,
          })),
        };
        void saveMotionDraft(draftPayload);
        if (userId) {
          void syncMotionDraftToCloud(userId, draftPayload);
        }
      }
    }, 350);
    historyDebounceRef.current = timer;

    return () => {
      clearTimeout(timer);
      historyDebounceRef.current = null;
    };
  }, [slides, settings, userId]);

  // Garbage-collect blob URLs no longer referenced by active slides, audio, or Undo/Redo stack
  useEffect(() => {
    const referencedUrls = new Set<string>();
    const addSnapUrls = (snap: MotionEditorSnapshot) => {
      snap.slides.forEach((s) => {
        if (s.srcUrl) {
          trackedBlobUrlsRef.current.add(s.srcUrl);
          referencedUrls.add(s.srcUrl);
        }
      });
      if (snap.settings.audio?.blobUrl) {
        trackedBlobUrlsRef.current.add(snap.settings.audio.blobUrl);
        referencedUrls.add(snap.settings.audio.blobUrl);
      }
    };
    addSnapUrls({ slides, settings });
    addSnapUrls(historyStack.present);
    historyStack.past.forEach(addSnapUrls);
    historyStack.future.forEach(addSnapUrls);

    const unused = collectUnusedBlobUrls(trackedBlobUrlsRef.current, referencedUrls);
    unused.forEach((u) => {
      URL.revokeObjectURL(u);
      trackedBlobUrlsRef.current.delete(u);
    });
  }, [slides, settings, historyStack]);

  // Cleanup all remaining blob URLs, cached ImageBitmaps, and in-flight renders on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      trackedBlobUrlsRef.current.forEach((u) => {
        URL.revokeObjectURL(u);
      });
      trackedBlobUrlsRef.current.clear();
      bitmapCacheRef.current.forEach((bmp) => {
        if ('close' in bmp && typeof bmp.close === 'function') {
          bmp.close();
        }
      });
      bitmapCacheRef.current.clear();
    };
  }, []);

  // Check for restorable draft on mount when studio starts empty
  useEffect(() => {
    if (slides.length > 0) return;
    let cancelled = false;
    void loadMotionDraft().then((draft) => {
      if (!cancelled && draft && draft.slides.length > 0 && draft.slides.every((s) => Boolean(s.blob))) {
        setAvailableDraft(draft);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleUndoMotion = useCallback(() => {
    if (historyDebounceRef.current) {
      clearTimeout(historyDebounceRef.current);
      historyDebounceRef.current = null;
    }
    const fp = computeSnapshotFingerprint(slides, settings);
    let workingStack = historyStack;
    if (fp !== lastFingerprintRef.current) {
      workingStack = pushHistorySnapshot(workingStack, { slides, settings });
      lastFingerprintRef.current = fp;
    }
    if (workingStack.past.length === 0) return;
    const nextStack = undoHistorySnapshot<MotionEditorSnapshot>(workingStack);
    isRestoringHistoryRef.current = true;
    lastFingerprintRef.current = computeSnapshotFingerprint(nextStack.present.slides, nextStack.present.settings);
    setHistoryStack(nextStack);
    setSlides(nextStack.present.slides);
    setSettings(nextStack.present.settings);
    setSelectedSlideIndex(0);
  }, [historyStack, slides, settings]);

  const handleRedoMotion = useCallback(() => {
    if (historyDebounceRef.current) {
      clearTimeout(historyDebounceRef.current);
      historyDebounceRef.current = null;
    }
    if (historyStack.future.length === 0) return;
    const nextStack = redoHistorySnapshot<MotionEditorSnapshot>(historyStack);
    isRestoringHistoryRef.current = true;
    lastFingerprintRef.current = computeSnapshotFingerprint(nextStack.present.slides, nextStack.present.settings);
    setHistoryStack(nextStack);
    setSlides(nextStack.present.slides);
    setSettings(nextStack.present.settings);
    setSelectedSlideIndex(0);
  }, [historyStack]);

  const handleReorderSlide = useCallback((fromIdx: number, toIdx: number) => {
    setSlides((prev) => reorderArrayItem(prev, fromIdx, toIdx));
    setSelectedSlideIndex(toIdx);
  }, []);

  // Keyboard transport & slide shortcuts (Space play/pause, Left/Right step, Delete remove, Ctrl+Z/Shift+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (isEditableKeyboardTarget(target?.tagName) || target?.isContentEditable) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedoMotion();
        } else {
          handleUndoMotion();
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedoMotion();
        return;
      }

      if (slides.length === 0) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        const nextIdx = Math.max(0, selectedSlideIndex - 1);
        setSelectedSlideIndex(nextIdx);
        setCurrentTimeSec(slideStartTimesSec[nextIdx] ?? 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        const nextIdx = Math.min(slides.length - 1, selectedSlideIndex + 1);
        setSelectedSlideIndex(nextIdx);
        setCurrentTimeSec(slideStartTimesSec[nextIdx] ?? 0);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        setSlides((prev) => prev.filter((_, i) => i !== selectedSlideIndex));
        setSelectedSlideIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key.toLowerCase() === 'c' && !mod) {
        setCompareOriginal(true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'c') {
        setCompareOriginal(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    slides.length,
    selectedSlideIndex,
    slideStartTimesSec,
    handleUndoMotion,
    handleRedoMotion,
  ]);

  const handleRestoreDraft = () => {
    if (!availableDraft) return;
    if (historyDebounceRef.current) {
      clearTimeout(historyDebounceRef.current);
      historyDebounceRef.current = null;
    }
    const restoredSlides: MediaSlide[] = availableDraft.slides.map((s) => ({
      ...s,
      srcUrl: s.blob ? URL.createObjectURL(s.blob) : '',
    }));
    const restoredSettings: VideoSettings = {
      ...settings,
      ...availableDraft.settings,
      slides: [],
    };
    isRestoringHistoryRef.current = true;
    lastFingerprintRef.current = computeSnapshotFingerprint(restoredSlides, restoredSettings);
    setHistoryStack(createHistoryStack<MotionEditorSnapshot>({ slides: restoredSlides, settings: restoredSettings }));
    setSlides(restoredSlides);
    setSettings(restoredSettings);
    setAvailableDraft(null);
    setSelectedSlideIndex(0);
    onToast('Draft Restored', `Restored ${restoredSlides.length} slide(s) from local draft.`, 'success');
  };

  // Handle uploading multiple images or video clips
  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files) as File[];

    const newSlides: MediaSlide[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const url = URL.createObjectURL(file);

      // Read dimensions from image
      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth || 1920, h: img.naturalHeight || 1080 });
        img.onerror = () => resolve({ w: 1920, h: 1080 });
        img.src = url;
      });

      newSlides.push({
        id: `slide-${Date.now()}-${i}`,
        name: file.name,
        srcUrl: url,
        blob: file,
        width: dims.w,
        height: dims.h,
        motion: (['zoom_in', 'pan_left', 'zoom_out', 'pan_right'] as SlideMotion[])[i % 4],
        included: true,
      });
    }

    setSlides((prev) => [...prev, ...newSlides]);
    onToast('Media Added', `Loaded ${newSlides.length} slide(s) into Motion Video Studio.`, 'success');
  };

  // Load 3-slide offline demo storyboard for zero-friction onboarding
  const handleLoadDemoStoryboard = () => {
    const specs = getDemoMotionStoryboardSpecs();
    const demoSlides: MediaSlide[] = specs.map((spec) => {
      const blob = svgDataUrlToBlob(spec.srcUrl);
      const url = URL.createObjectURL(blob);
      return {
        id: `${spec.id}-${Date.now()}`,
        name: spec.name,
        srcUrl: url,
        blob,
        width: spec.width,
        height: spec.height,
        motion: spec.motion,
        visualEffect: spec.visualEffect,
        captionText: spec.captionText,
        captionPos: 'bottom',
        captionSize: 'medium',
        captionColor: '#ffffff',
        included: true,
      };
    });
    setSlides(demoSlides);
    setSelectedSlideIndex(0);
    setCurrentTimeSec(0);
    setSettings((prev) => ({
      ...prev,
      aspectRatio: '16:9',
      colorGrade: 'golden_hour',
      visualEffect: 'sunbeam_sweep',
      viralHook: {
        text: 'Watch how 1 storyboard becomes 6 Reels',
        animation: 'glass_pill',
        position: 'top',
      },
    }));
    onToast('Demo Storyboard Ready', '3 slides loaded! Press Play or click Auto-Build 6 Reels.', 'success');
  };

  // Import split panels from Storyboard Slicer if available
  const handleImportSlices = () => {
    if (!existingPanels || existingPanels.length === 0) {
      onToast('No Slices Found', 'Slice an image in the Storyboard Slicer first.', 'warning');
      return;
    }

    const imported: MediaSlide[] = buildHandoffSlideSpecs(existingPanels).map((spec) => ({
      ...spec,
      srcUrl: spec.blob ? URL.createObjectURL(spec.blob) : '',
    }));

    setSlides(imported);
    setSettings((prev) => ({ ...prev, aspectRatio: inferVideoAspectRatioFromPanels(existingPanels) }));
    onToast('Panels Imported', `Imported ${imported.length} sliced storyboard panels.`, 'success');
  };

  // Re-decode bitmaps only when slide srcUrls or target dimensions change (evicting stale bitmaps cleanly)
  const slideMediaKey = activeSlides.map((s) => `${s.id}:${s.srcUrl}`).join('|');
  useEffect(() => {
    let cancelled = false;

    async function loadBitmaps() {
      if (activeSlides.length === 0) {
        setSlideBitmaps([]);
        return;
      }

      const activeKeys = new Set<string>();
      const bitmaps: (ImageBitmap | HTMLCanvasElement)[] = [];
      for (const slide of activeSlides) {
        if (cancelled) return;
        const cacheKey = `${slide.srcUrl}|${targetWidth}x${targetHeight}`;
        activeKeys.add(cacheKey);
        const cached = bitmapCacheRef.current.get(cacheKey);
        if (cached) {
          bitmaps.push(cached);
          continue;
        }
        try {
          const fakePanel: PanelSlice = {
            id: slide.id,
            index: 1,
            originalIndex: 1,
            row: 0,
            col: 0,
            sourceX: 0,
            sourceY: 0,
            sourceWidth: slide.width,
            sourceHeight: slide.height,
            outputWidth: slide.width,
            outputHeight: slide.height,
            filename: `${slide.name}.png`,
            format: 'png',
            blob: slide.blob,
          };
          const bmp = await prepareSlideBitmap(fakePanel, targetWidth, targetHeight);
          bitmapCacheRef.current.set(cacheKey, bmp);
          bitmaps.push(bmp);
        } catch (e) {
          console.error('Failed to prepare slide bitmap:', e);
        }
      }

      // Close evicted bitmaps no longer needed
      bitmapCacheRef.current.forEach((bmp, k) => {
        if (!activeKeys.has(k)) {
          if ('close' in bmp && typeof bmp.close === 'function') {
            bmp.close();
          }
          bitmapCacheRef.current.delete(k);
        }
      });

      if (!cancelled) {
        setSlideBitmaps(bitmaps);
      }
    }

    loadBitmaps();
    return () => {
      cancelled = true;
    };
  }, [slideMediaKey, targetWidth, targetHeight]);

  // Real-time canvas render loop
  const drawCurrentFrame = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas || slideBitmaps.length === 0) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      renderExactFrame(
        ctx,
        slideBitmaps,
        slideConfigs,
        settings,
        timeSec,
        canvas.width,
        canvas.height,
        compareOriginal
      );
    },
    [slideBitmaps, slideConfigs, settings, compareOriginal]
  );

  // Playback timer loop
  useEffect(() => {
    if (!isPlaying) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      return;
    }

    let lastTimestamp = performance.now();

    const loop = (timestamp: number) => {
      const dt = (timestamp - lastTimestamp) / 1000;
      lastTimestamp = timestamp;

      setCurrentTimeSec((prev) => {
        const next = prev + dt;
        if (next >= totalDuration) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });

      animFrameRef.current = requestAnimationFrame(loop);
    };

    animFrameRef.current = requestAnimationFrame(loop);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isPlaying, totalDuration]);

  // Update canvas when time changes
  useEffect(() => {
    drawCurrentFrame(currentTimeSec);
  }, [currentTimeSec, drawCurrentFrame]);

  // Audio track handler with Web Audio API beat detection
  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const url = URL.createObjectURL(file);
    setSettings((prev) => ({
      ...prev,
      audio: {
        file,
        name: file.name,
        blobUrl: url,
        loop: true,
        trimToVideo: true,
        fadeOut: true,
      },
    }));

    try {
      const analysis = await analyzeAudioFileBeats(file);
      const slideDurationsSec =
        analysis.beatTimesSec.length >= 2 && activeSlides.length > 0
          ? buildBeatAlignedSlideDurations(activeSlides.length, analysis.beatTimesSec, settings.durationPerSlide)
          : undefined;

      setSettings((prev) => ({
        ...prev,
        beatSyncEnabled: analysis.beatTimesSec.length >= 2,
        beatPulseIntensity: analysis.beatTimesSec.length >= 2 ? 0.5 : 0,
        slideDurationsSec,
        audio: prev.audio
          ? {
              ...prev.audio,
              duration: analysis.durationSec || undefined,
              bpm: analysis.bpm,
              beatTimesSec: analysis.beatTimesSec,
            }
          : prev.audio,
      }));
      onToast(
        'Soundtrack & Beats Ready',
        analysis.beatTimesSec.length >= 2
          ? `${file.name} (${analysis.bpm} BPM, ${analysis.beatTimesSec.length} beats detected)`
          : file.name,
        'success'
      );
    } catch {
      onToast('Soundtrack Added', file.name, 'success');
    }
  };

  // Apply one of the 6 auto-generated Rendy-style reel variations
  const applyReelVariation = (preset: ReelVariationPreset) => {
    setActiveVariationId(preset.id);
    setCurrentTimeSec(0);
    setSlides((prev) =>
      prev.map((s, idx) => ({
        ...s,
        motion: preset.slideMotions[idx % preset.slideMotions.length],
        visualEffect: undefined,
      }))
    );
    const beatTimes = settings.audio?.beatTimesSec || [];
    const shouldBeatSync = preset.useBeatSync && beatTimes.length >= 2;
    const slideDurationsSec = shouldBeatSync
      ? buildBeatAlignedSlideDurations(activeSlides.length, beatTimes, preset.durationPerSlide)
      : undefined;

    setSettings((prev) => ({
      ...prev,
      durationPerSlide: preset.durationPerSlide,
      transition: preset.transition,
      easing: preset.easing,
      colorGrade: preset.colorGrade,
      visualEffect: preset.visualEffect,
      beatSyncEnabled: shouldBeatSync,
      beatPulseIntensity: preset.beatPulseIntensity,
      slideDurationsSec,
      viralHook: preset.viralHookText
        ? {
            text: preset.viralHookText,
            animation: preset.hookAnimation || 'pop',
            position: 'top',
          }
        : undefined,
    }));
  };

  const handleAutoDirector = () => {
    if (activeSlides.length === 0) {
      onToast('Add Media First', 'Upload a storyboard or images to run Auto-Director.', 'warning');
      return;
    }

    const profiles: SlideVisualProfile[] = activeSlides.map((s) => {
      const url = s.blobUrl;
      if (!url || typeof document === 'undefined') {
        return { focalX: 0.5, focalY: 0.5, avgLuminance: 128, warmth: 0 };
      }
      const img = document.querySelector<HTMLImageElement>(`img[src="${url}"]`);
      if (img && img.complete && img.naturalWidth > 0) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 48;
          canvas.height = 48;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(img, 0, 0, 48, 48);
            const data = ctx.getImageData(0, 0, 48, 48).data;
            return analyzeSlidePixels(data, 48, 48);
          }
        } catch {
          // Fall back to balanced center profile
        }
      }
      return { focalX: 0.5, focalY: 0.5, avgLuminance: 128, warmth: 0 };
    });

    const plan = runAutoDirector(profiles, settings.aspectRatio, settings.viralHook?.text);
    setCurrentTimeSec(0);
    setSlides((prev) =>
      prev.map((s, idx) => ({
        ...s,
        motion: plan.slideMotions[idx % plan.slideMotions.length],
        captionColor: s.captionText ? plan.captionColor : s.captionColor,
        captionPos: s.captionText ? plan.captionPosition : s.captionPos,
      }))
    );

    const beatTimes = settings.audio?.beatTimesSec || [];
    const shouldBeatSync = beatTimes.length >= 2;
    const slideDurationsSec = shouldBeatSync
      ? buildBeatAlignedSlideDurations(activeSlides.length, beatTimes, plan.durationPerSlide)
      : undefined;

    setSettings((prev) => ({
      ...prev,
      durationPerSlide: plan.durationPerSlide,
      transition: plan.transition,
      transitionDuration: plan.transitionDuration,
      easing: 'ease-in-out',
      colorGrade: plan.colorGrade,
      visualEffect: plan.visualEffect,
      beatSyncEnabled: shouldBeatSync ? true : prev.beatSyncEnabled,
      beatPulseIntensity: plan.beatPulseIntensity,
      slideDurationsSec: slideDurationsSec ?? prev.slideDurationsSec,
      viralHook: plan.viralHook,
    }));

    synthesizeTransitionWhoosh(0.18);
    onToast('Auto-Director Ready', plan.summary, 'success');
  };

  const handleAutoGenerateVariations = () => {
    if (activeSlides.length === 0) {
      onToast('Add Media First', 'Upload photos or import sliced panels to build 6 reel variations.', 'warning');
      return;
    }
    const generated = generateRendyVariations(
      activeSlides.length,
      settings.audio?.beatTimesSec || [],
      settings.audio?.bpm
    );
    setVariations(generated);
    applyReelVariation(generated[0]);
    onToast('6 Reel Variations Ready', 'Click any variation card below the player to preview instantly.', 'success');
  };

  // Perform non-blocking video export with optional override label/settings for batch rendering
  const runExportJob = async (
    label: string,
    overrideSettings?: VideoSettings,
    overrideSlides?: MediaSlide[]
  ): Promise<RenderResult> => {
    const targetSlides = (overrideSlides || slides).filter((s) => s.included);
    if (targetSlides.length === 0) {
      onToast('No Slides', 'Please upload or add at least one slide to render video.', 'warning');
      throw new Error('No slides included');
    }

    setIsPlaying(false);
    setIsRendering(true);
    setRenderProgress(null);
    setRenderNotice(null);

    const jobId = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const startedAt = Date.now();
    setExportQueue((q) =>
      upsertExportQueueItem(q, {
        id: jobId,
        label,
        status: 'rendering',
        percentage: 0,
        stage: 'Preparing frames...',
        startedAt,
        etaSec: null,
      })
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const effectiveSettings = overrideSettings || settings;
      const { width, height } = getVideoDimensions(
        effectiveSettings.aspectRatio,
        effectiveSettings.resolution
      );
      const isWebCodecs = await checkWebCodecsSupport(width, height, effectiveSettings.fps);
      if (!isWebCodecs) {
        setRenderNotice('MP4 not supported on this browser, exporting WebM');
      }

      const panelItems: PanelSlice[] = targetSlides.map((s, idx) => ({
        id: s.id,
        index: idx + 1,
        originalIndex: idx + 1,
        row: 0,
        col: 0,
        sourceX: 0,
        sourceY: 0,
        sourceWidth: s.width,
        sourceHeight: s.height,
        outputWidth: s.width,
        outputHeight: s.height,
        filename: `${s.name}.png`,
        format: 'png',
        blob: s.blob,
      }));

      const builtConfigs: SlideItemConfig[] = targetSlides.map((s, idx) => ({
        id: s.id,
        panelIndex: idx,
        motion: s.motion,
        visualEffect: s.visualEffect,
        caption: s.captionText
          ? {
              text: s.captionText,
              position: s.captionPos || 'bottom',
              size: s.captionSize || 'medium',
              color: s.captionColor || '#ffffff',
            }
          : undefined,
        included: true,
      }));

      const finalSettings: VideoSettings = {
        ...effectiveSettings,
        slides: builtConfigs,
      };

      const result = await renderVideoExport(
        panelItems,
        finalSettings,
        (prog) => {
          setRenderProgress(prog);
          const etaSec = computeEtaSeconds(prog.percentage, Date.now() - startedAt);
          setExportQueue((q) =>
            upsertExportQueueItem(q, {
              id: jobId,
              label,
              status: 'rendering',
              percentage: prog.percentage,
              stage: prog.stage,
              startedAt,
              etaSec,
            })
          );
        },
        controller.signal
      );

      setIsRendering(false);
      setRenderProgress(null);
      setExportQueue((q) =>
        upsertExportQueueItem(q, {
          id: jobId,
          label,
          status: 'done',
          percentage: 100,
          stage: `${formatBytes(result.sizeBytes)} ready`,
          startedAt,
          etaSec: 0,
          sizeBytes: result.sizeBytes,
          filename: result.filename,
          blob: result.blob,
        })
      );

      onToast(
        'Video Ready',
        `Successfully rendered ${result.filename} (${formatBytes(result.sizeBytes)}).`,
        'success'
      );

      downloadBlob(result.blob, result.filename);

      onExportSuccess?.({
        filename: result.filename,
        count: targetSlides.length,
        mode: 'video',
        resolution: `${effectiveSettings.resolution} (${effectiveSettings.aspectRatio})`,
      });

      return result;
    } catch (err: any) {
      setIsRendering(false);
      setRenderProgress(null);
      const isCancelled = err?.message === 'Render cancelled by user.';
      setExportQueue((q) =>
        upsertExportQueueItem(q, {
          id: jobId,
          label,
          status: isCancelled ? 'cancelled' : 'error',
          percentage: 0,
          stage: isCancelled ? 'Cancelled' : 'Export failed',
          startedAt,
          etaSec: null,
          error: err?.message,
        })
      );
      if (!isCancelled) {
        onToast('Video Render Failed', err?.message || 'Could not export video.', 'error');
      } else {
        onToast('Render Cancelled', 'Export was aborted.', 'info');
      }
      throw err;
    }
  };

  const handleStartRender = async (): Promise<RenderResult> => {
    const activePreset = variations.find((v) => v.id === activeVariationId);
    return runExportJob(activePreset ? activePreset.name : `Reel (${settings.aspectRatio})`);
  };

  const handleExportAllVariations = async () => {
    if (variations.length === 0 || activeSlides.length === 0 || isRendering) return;
    setIsQueueMinimized(false);
    for (const preset of variations) {
      const beatTimes = settings.audio?.beatTimesSec || [];
      const shouldBeatSync = preset.useBeatSync && beatTimes.length >= 2;
      const slideDurationsSec = shouldBeatSync
        ? buildBeatAlignedSlideDurations(activeSlides.length, beatTimes, preset.durationPerSlide)
        : undefined;
      const variantSlides: MediaSlide[] = slides.map((s, idx) => ({
        ...s,
        motion: preset.slideMotions[idx % preset.slideMotions.length],
        visualEffect: undefined,
      }));
      const variantSettings: VideoSettings = {
        ...settings,
        durationPerSlide: preset.durationPerSlide,
        transition: preset.transition,
        easing: preset.easing,
        colorGrade: preset.colorGrade,
        visualEffect: preset.visualEffect,
        beatSyncEnabled: shouldBeatSync,
        beatPulseIntensity: preset.beatPulseIntensity,
        slideDurationsSec,
        viralHook: preset.viralHookText
          ? {
              text: preset.viralHookText,
              animation: preset.hookAnimation || 'pop',
              position: 'top',
            }
          : undefined,
      };
      try {
        await runExportJob(preset.name, variantSettings, variantSlides);
      } catch {
        break;
      }
    }
  };

  const currentSlide = slides[selectedSlideIndex];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      {/* Studio Header */}
      <header className="sticky top-14 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#0E1420]/90 backdrop-blur-md px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1 cursor-pointer text-xs shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Home</span>
          </button>
          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded bg-[#10B981] text-white flex items-center justify-center font-bold text-xs shrink-0">
              <Film className="w-3.5 h-3.5" />
            </div>
            <h1 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
              <span className="sm:hidden">Motion Studio</span>
              <span className="hidden sm:inline">Motion Graphic Video Studio</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Undo / Redo History Controls */}
          <div className="hidden sm:flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={handleUndoMotion}
              disabled={historyStack.past.length === 0}
              className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedoMotion}
              disabled={historyStack.future.length === 0}
              className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
              title="Redo (Ctrl+Shift+Z)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {existingPanels.length > 0 && (
            <button
              type="button"
              onClick={handleImportSlices}
              className="px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-lg text-[#10B981] dark:text-[#10B981] bg-[#10B981]/10 hover:bg-[#10B981]/20 border border-[#10B981]/30 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Import Sliced Panels ({existingPanels.length})</span>
              <span className="md:hidden">Import ({existingPanels.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleAutoGenerateVariations}
            disabled={isRendering || activeSlides.length === 0}
            className="px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-lg text-sky-700 dark:text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            title="Auto-Build 6 Reels"
          >
            <Wand2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Auto-Build 6 Reels</span>
            <span className="sm:hidden">6 Reels</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-lg text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Add Media</span>
            <span className="sm:hidden">Add</span>
          </button>

          <button
            type="button"
            onClick={handleStartRender}
            disabled={isRendering || activeSlides.length === 0}
            className="px-2.5 sm:px-4 py-1.5 text-xs font-semibold rounded-lg text-white bg-[#10B981] hover:bg-[#059669] shadow-sm transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{isRendering ? 'Rendering...' : 'Export MP4 Video'}</span>
            <span className="sm:hidden">{isRendering ? '...' : 'Export'}</span>
          </button>
        </div>
      </header>

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={handleUploadFiles}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/mp3,audio/wav,audio/m4a,audio/*"
        className="hidden"
        onChange={handleAudioUpload}
      />

      {/* Restorable Local Draft Banner */}
      {availableDraft && slides.length === 0 && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 text-xs">
            <div className="flex items-center gap-2 text-sky-900 dark:text-sky-200">
              <History className="w-4 h-4 text-[#10B981] shrink-0" />
              <span>
                Unsaved draft found ({availableDraft.slides.length} slide{availableDraft.slides.length !== 1 ? 's' : ''}, saved{' '}
                {new Date(availableDraft.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}).
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRestoreDraft}
                className="px-3 py-1 rounded-lg bg-[#10B981] hover:bg-[#059669] text-white font-semibold cursor-pointer"
              >
                Restore Last Draft
              </button>
              <button
                type="button"
                onClick={() => {
                  setAvailableDraft(null);
                  void clearMotionDraft();
                }}
                className="px-2 py-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Guided 3-Step Workflow Strip */}
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px]">
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            {studioReadiness.steps.map((st, idx) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  setActiveMobileTab(st.tabTarget);
                  if (st.id === 'media' && activeSlides.length === 0) {
                    fileInputRef.current?.click();
                  } else if (st.id === 'vibe' && activeSlides.length > 0 && variations.length === 0) {
                    handleAutoGenerateVariations();
                  } else if (st.id === 'audio_export' && !settings.audio) {
                    audioInputRef.current?.click();
                  }
                }}
                className="flex items-center gap-1.5 text-left cursor-pointer group"
                title={st.hint}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center font-mono text-[10px] font-bold transition-colors ${
                    st.completed
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {st.completed ? <Check className="w-3 h-3" /> : st.stepNumber}
                </span>
                <span
                  className={`font-semibold group-hover:text-[#10B981] transition-colors ${
                    st.completed ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {st.title}
                </span>
                {idx < studioReadiness.steps.length - 1 && (
                  <ChevronRight className="w-3 h-3 text-slate-300 dark:text-slate-700 hidden sm:inline" />
                )}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
            <span className="hidden md:inline">
              <kbd className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">Space</kbd> Play ·{' '}
              <kbd className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">←/→</kbd> Slide ·{' '}
              <kbd className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">C</kbd> Raw
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold">
              {studioReadiness.completionPercent}% Ready
            </span>
          </div>
        </div>
      </div>

      {/* Main Studio Viewport */}
      <main className="flex-1 max-w-7xl mx-auto w-full p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Canvas Preview Player (sticky only on lg+ desktop so mobile tabs are never occluded) */}
        <div className="lg:col-span-7 lg:sticky lg:top-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-5 shadow-xs space-y-3 sm:space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" />
              <span className="text-xs font-bold uppercase font-mono tracking-wider text-slate-900 dark:text-white">
                CANVAS PREVIEW ({settings.aspectRatio} · {settings.resolution})
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs text-slate-500 dark:text-slate-400">
              <div className="hidden sm:flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[10px]">
                {(
                  [
                    { id: 'none', label: 'No Guide' },
                    { id: 'instagram_reels', label: 'IG Reels' },
                    { id: 'tiktok', label: 'TikTok' },
                    { id: 'youtube_shorts', label: 'Shorts' },
                  ] as { id: SafeZonePlatform; label: string }[]
                ).map((sz) => (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() => setSafeZonePlatform(sz.id)}
                    className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer ${
                      safeZonePlatform === sz.id
                        ? 'bg-white dark:bg-slate-700 text-[#10B981] shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                    title={`Toggle ${sz.label} Safe-Zone Overlay (Preview only)`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
              <span>
                {currentTimeSec.toFixed(1)}s / {totalDuration.toFixed(1)}s
              </span>
            </div>
          </div>

          {/* Interactive Player Viewport */}
          <div className="relative w-full h-[36vh] sm:h-[420px] lg:h-[480px] mx-auto bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center shadow-inner p-1">
            <div className={`relative ${getPreviewContainerClasses(settings.aspectRatio)} flex items-center justify-center`}>
              <canvas
                ref={canvasRef}
                width={targetWidth}
                height={targetHeight}
                className="w-full h-full object-contain rounded-sm"
              />

              {/* Preview-only Social Safe-Zone Overlay synced 1:1 with canvas aspect box */}
              {safeZonePlatform !== 'none' && slides.length > 0 && (() => {
                const sz = getSafeZoneMargins(safeZonePlatform, settings.aspectRatio);
                return (
                  <div className="pointer-events-none absolute inset-0 border border-dashed border-sky-400/70">
                    {/* Top UI occlusion */}
                    <div
                      className="absolute inset-x-0 top-0 bg-[#FFD400]/15 border-b border-dashed border-amber-400/70 flex items-end justify-center pb-0.5"
                      style={{ height: `${sz.topRatio * 100}%` }}
                    >
                      <span className="text-[9px] font-mono text-amber-200 bg-black/50 px-1 rounded">
                        {sz.label} Header HUD
                      </span>
                    </div>
                    {/* Right action icons occlusion */}
                    <div
                      className="absolute right-0 bg-rose-500/15 border-l border-dashed border-rose-400/70"
                      style={{
                        top: `${sz.topRatio * 100}%`,
                        bottom: `${sz.bottomRatio * 100}%`,
                        width: `${sz.rightRatio * 100}%`,
                      }}
                    />
                    {/* Bottom caption/nav occlusion */}
                    <div
                      className="absolute inset-x-0 bottom-0 bg-rose-500/20 border-t border-dashed border-rose-400/80 flex items-start justify-center pt-1"
                      style={{ height: `${sz.bottomRatio * 100}%` }}
                    >
                      <span className="text-[9px] font-mono text-rose-200 bg-black/60 px-1.5 rounded">
                        Avoid text here ({sz.label} captions/UI)
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {slides.length > 0 && compareOriginal && (
              <div className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/75 border border-white/20 text-[10px] font-mono font-bold text-amber-300 tracking-wider">
                {getCanvasPreviewModeLabel(true)}
              </div>
            )}

            {slides.length === 0 && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-300 space-y-3 bg-slate-950/85">
                <Film className="w-10 h-10 opacity-60 text-[#10B981]" />
                <div className="space-y-1 max-w-xs">
                  <p className="text-xs font-semibold text-white">No media loaded yet</p>
                  <p className="text-[11px] text-slate-400">
                    Upload photos, import sliced panels, or test instantly with our 3-slide demo storyboard.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleLoadDemoStoryboard}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#10B981] hover:bg-[#059669] text-white cursor-pointer flex items-center gap-1.5 shadow-sm"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Load Demo Storyboard (3 Slides)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#10B981] hover:bg-[#059669] text-white cursor-pointer"
                  >
                    Upload Images / Clips
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Scrubber & Controls with Beat-Onset Tick Marks */}
          <div className="space-y-2 pt-2">
            <div className="relative pt-1 pb-1">
              <input
                type="range"
                min="0"
                max={Math.max(1, totalDuration)}
                step="0.05"
                value={currentTimeSec}
                onChange={(e) => {
                  setIsPlaying(false);
                  setCurrentTimeSec(parseFloat(e.target.value));
                }}
                className="relative z-10 w-full accent-[#10B981] cursor-pointer h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none"
              />
              {beatMarkerPercents.length > 0 && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2">
                  {beatMarkerPercents.slice(0, 64).map((pct, i) => (
                    <span
                      key={i}
                      style={{ left: `${pct}%` }}
                      className="absolute bottom-0 w-0.5 h-1.5 bg-[#10B981]/75 rounded-full"
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-xs font-mono">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPlaying(!isPlaying)}
                  disabled={activeSlides.length === 0}
                  aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                  className="w-8 h-8 rounded-lg bg-[#10B981] hover:bg-[#059669] text-white flex items-center justify-center cursor-pointer disabled:opacity-50"
                >
                  {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentTimeSec(0)}
                  className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  title="Rewind to start"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                {activeSlides.length > 0 && (
                  <button
                    type="button"
                    onMouseDown={() => setCompareOriginal(true)}
                    onMouseUp={() => setCompareOriginal(false)}
                    onMouseLeave={() => setCompareOriginal(false)}
                    onTouchStart={() => setCompareOriginal(true)}
                    onTouchEnd={() => setCompareOriginal(false)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-sans font-semibold border transition-colors cursor-pointer flex items-center gap-1 select-none ${
                      compareOriginal
                        ? 'bg-[#FFD400] text-black border-[#FFD400]'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                    title="Press and hold (or hold C) to compare original frame before grading and FX"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{compareOriginal ? getCanvasPreviewModeLabel(true) : 'Hold: Compare Raw'}</span>
                  </button>
                )}
              </div>

              <div className="text-slate-500 dark:text-slate-400">
                {activeSlides.length} Slide{activeSlides.length !== 1 ? 's' : ''} · {settings.fps} FPS
              </div>
            </div>
          </div>

          {/* 6 Auto-Generated Reel Variations Strip (Rendy-style Batch Builder) */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold uppercase font-mono tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#10B981]" />
                <span>Rendy-Style Reel Variations (1 Batch → 6 Reels)</span>
              </span>
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={handleAutoDirector}
                  disabled={isRendering || activeSlides.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#00E676] hover:bg-[#10B981] text-[#041812] text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-40 shadow-xs"
                  title="Automatically choose the best camera moves, color grade, pacing, and transitions"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Auto-Director</span>
                </button>
                {variations.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportAllVariations}
                    disabled={isRendering || activeSlides.length === 0}
                    className="text-[11px] font-semibold text-[#10B981] hover:underline cursor-pointer disabled:opacity-40"
                  >
                    Export All 6
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAutoGenerateVariations}
                  disabled={activeSlides.length === 0}
                  className="text-[11px] font-semibold text-[#10B981] hover:underline cursor-pointer disabled:opacity-40"
                >
                  {variations.length > 0 ? 'Regenerate 6' : 'Generate 6 Reels'}
                </button>
              </div>
            </div>
            {variations.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {variations.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => applyReelVariation(v)}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      activeVariationId === v.id
                        ? 'border-[#10B981] bg-sky-50/70 dark:bg-sky-950/30 shadow-2xs'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                        {v.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-mono text-slate-600 dark:text-slate-300 shrink-0">
                        {v.badge}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
                      {v.description}
                    </p>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Upload or import photos, then click <strong>Generate 6 Reels</strong> for instant camera-controlled &amp; FX variations (100% local, zero API keys).
              </p>
            )}
          </div>
        </div>

        {/* Right Column: Settings & Slide Inspector */}
        <div className="lg:col-span-5 space-y-4 sm:space-y-5 pb-16 lg:pb-0">
          {/* Mobile Tabbed Control Sheet Switcher (< lg) */}
          <div className="lg:hidden grid grid-cols-4 gap-1 p-1 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 shadow-sm text-[11px]">
            {getStudioInspectorTabs().map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveMobileTab(tab.id)}
                className={`py-1.5 px-2 rounded-lg font-semibold transition-all cursor-pointer truncate ${
                  activeMobileTab === tab.id
                    ? 'bg-[#10B981] text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab.shortLabel}
              </button>
            ))}
          </div>

          {/* Section: Global Video Settings */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 pb-2.5">
              <span className="font-bold uppercase font-mono tracking-wider text-slate-900 dark:text-white">
                VIDEO CONFIGURATION
              </span>
              <span className="text-[10px] font-mono text-[#10B981] dark:text-[#10B981]">
                {settings.aspectRatio} · {settings.resolution}
              </span>
            </div>

            <div className={activeMobileTab === 'motion' ? 'space-y-4' : 'hidden lg:block space-y-4'}>

            {/* Aspect Ratio */}
            <div className="space-y-1.5">
              <label className="text-slate-600 dark:text-slate-400 font-medium">Aspect Ratio:</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: '9:16', label: '9:16 Story/Reel' },
                  { id: '16:9', label: '16:9 Landscape' },
                  { id: '1:1', label: '1:1 Square' },
                ].map((ar) => (
                  <button
                    key={ar.id}
                    type="button"
                    onClick={() => setSettings((prev) => ({ ...prev, aspectRatio: ar.id as any }))}
                    className={`py-1.5 px-2 rounded-lg font-medium transition-all cursor-pointer ${
                      settings.aspectRatio === ar.id
                        ? 'bg-[#10B981] text-white font-bold shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    {ar.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Resolution & FPS */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-slate-600 dark:text-slate-400 font-medium">Resolution:</label>
                <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                  {(['1080p', '720p'] as VideoResolution[]).map((res) => (
                    <button
                      key={res}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, resolution: res }))}
                      className={`flex-1 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        settings.resolution === res
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      {res}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-slate-600 dark:text-slate-400 font-medium">Frame Rate:</label>
                <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                  {([30, 24] as VideoFps[]).map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, fps }))}
                      className={`flex-1 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        settings.fps === fps
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      {fps} FPS
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Slide Duration Slider */}
            <div className="space-y-1">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Duration per Slide:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {settings.durationPerSlide}s
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="10"
                step="0.5"
                value={settings.durationPerSlide}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, durationPerSlide: parseFloat(e.target.value) }))
                }
                className="w-full accent-[#10B981] cursor-pointer h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none"
              />
            </div>

            {/* Transitions */}
            <div className="space-y-1.5">
              <label className="text-slate-600 dark:text-slate-400 font-medium">Transition Style:</label>
              <div className="grid grid-cols-5 gap-1 text-[11px]">
                {(['fade', 'slide', 'zoom', 'wipe', 'none'] as VideoTransition[]).map((tr) => (
                  <button
                    key={tr}
                    type="button"
                    onClick={() => setSettings((prev) => ({ ...prev, transition: tr }))}
                    className={`py-1 px-1 rounded-md capitalize font-medium cursor-pointer ${
                      settings.transition === tr
                        ? 'bg-[#10B981] text-white font-bold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {tr}
                  </button>
                ))}
              </div>
            </div>

            </div>

            {/* Soundtrack Upload + Beat Sync */}
            <div className={`${activeMobileTab === 'audio' ? 'block' : 'hidden lg:block'} pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-2`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-[#10B981]" />
                  <span className="text-slate-700 dark:text-slate-300 font-medium">Audio Soundtrack:</span>
                </div>
                {settings.audio ? (
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((prev) => ({
                        ...prev,
                        audio: undefined,
                        beatSyncEnabled: false,
                        slideDurationsSec: undefined,
                      }))
                    }
                    className="text-red-500 hover:text-red-600 text-[10px] cursor-pointer"
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="text-[#10B981] hover:underline font-semibold cursor-pointer"
                  >
                    + Add Audio
                  </button>
                )}
              </div>
              {settings.audio && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    â™ª {settings.audio.name} {settings.audio.bpm ? `· ${settings.audio.bpm} BPM` : ''}
                  </div>
                  {(settings.audio.beatTimesSec?.length ?? 0) >= 2 && (
                    <label className="flex items-center justify-between text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                      <span>Snap cuts &amp; pulse to music beats ({settings.audio.beatTimesSec?.length} beats)</span>
                      <input
                        type="checkbox"
                        checked={Boolean(settings.beatSyncEnabled)}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          const beats = settings.audio?.beatTimesSec || [];
                          setSettings((prev) => ({
                            ...prev,
                            beatSyncEnabled: enabled,
                            beatPulseIntensity: enabled ? 0.5 : 0,
                            slideDurationsSec: enabled
                              ? buildBeatAlignedSlideDurations(activeSlides.length, beats, prev.durationPerSlide)
                              : undefined,
                          }));
                        }}
                        className="accent-[#10B981] cursor-pointer"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* Rendy Look & Procedural Visual FX */}
            <div className={`${activeMobileTab === 'look' ? 'block' : 'hidden lg:block'} pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-3`}>
              <div className="space-y-1">
                <label className="text-slate-600 dark:text-slate-400 font-medium">Atmosphere Look:</label>
                <div className="grid grid-cols-5 gap-1 text-[10px]">
                  {(
                    [
                      { id: 'none', label: 'Natural' },
                      { id: 'crisp_luxury', label: 'Crisp' },
                      { id: 'golden_hour', label: 'Golden' },
                      { id: 'twilight', label: 'Twilight' },
                      { id: 'noir_cinema', label: 'Noir' },
                    ] as { id: ColorGradeType; label: string }[]
                  ).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, colorGrade: g.id }))}
                      className={`py-1 px-1 rounded-md font-medium cursor-pointer ${
                        (settings.colorGrade || 'none') === g.id
                          ? 'bg-[#10B981] text-white font-bold'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-slate-600 dark:text-slate-400 font-medium flex items-center gap-1">
                  <Droplets className="w-3 h-3 text-sky-500" />
                  <Flame className="w-3 h-3 text-[#FFD400]" />
                  <span>Animated Visual FX (Client-Side):</span>
                </label>
                <div className="grid grid-cols-5 gap-1 text-[10px]">
                  {(
                    [
                      { id: 'none', label: 'None' },
                      { id: 'water_shimmer', label: 'Water' },
                      { id: 'fire_embers', label: 'Fire' },
                      { id: 'sunbeam_sweep', label: 'Sunbeam' },
                      { id: 'film_grain', label: 'Grain' },
                    ] as { id: VisualEffectType; label: string }[]
                  ).map((fx) => (
                    <button
                      key={fx.id}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, visualEffect: fx.id }))}
                      className={`py-1 px-1 rounded-md font-medium cursor-pointer ${
                        (settings.visualEffect || 'none') === fx.id
                          ? 'bg-[#10B981] text-white font-bold'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {fx.label}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-400">
                  Procedural Canvas FX (no API key). Generative Virtual Staging / AI Actors require an external video model API.
                </p>
              </div>

              </div>

              <div className={`${activeMobileTab === 'hooks' ? 'block' : 'hidden lg:block'} pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5`}>
                <div className="flex items-center justify-between">
                  <label className="text-slate-600 dark:text-slate-400 font-medium">Viral Text Hook (Opening):</label>
                  {settings.viralHook?.text && (
                    <button
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, viralHook: undefined }))}
                      className="text-[10px] text-red-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="e.g. Wait until you see the inside..."
                  value={settings.viralHook?.text || ''}
                  onChange={(e) => {
                    const text = e.target.value;
                    setSettings((prev) => ({
                      ...prev,
                      viralHook: text
                        ? {
                            text,
                            animation: prev.viralHook?.animation || 'pop',
                            position: 'top',
                          }
                        : undefined,
                    }));
                  }}
                  className="w-full p-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-[11px]"
                />
                <div className="flex flex-wrap gap-1">
                  {VIRAL_HOOK_TEMPLATES.slice(0, 3).map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() =>
                        setSettings((prev) => ({
                          ...prev,
                          viralHook: {
                            text: tpl,
                            animation: prev.viralHook?.animation || 'pop',
                            position: 'top',
                          },
                        }))
                      }
                      className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      {tpl}
                    </button>
                  ))}
                  {settings.viralHook?.text && (
                    <select
                      value={settings.viralHook.animation}
                      onChange={(e) => {
                        const anim = e.target.value as HookAnimationType;
                        setSettings((prev) =>
                          prev.viralHook
                            ? { ...prev, viralHook: { ...prev.viralHook, animation: anim } }
                            : prev
                        );
                      }}
                      className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <option value="pop">Pop In</option>
                      <option value="slide_up">Slide Up</option>
                      <option value="glass_pill">Glass Pill</option>
                    </select>
                  )}
                </div>
              </div>
          </div>

          {/* Section: Slide Sequence & Ken Burns Motion Inspector */}
          <div className={`${activeMobileTab === 'motion' || activeMobileTab === 'hooks' ? 'block' : 'hidden lg:block'} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4 text-xs`}>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 pb-2.5">
              <span className="font-bold uppercase font-mono tracking-wider text-slate-900 dark:text-white">
                SLIDE TIMELINE & MOTION ({slides.length})
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[#10B981] hover:underline cursor-pointer font-semibold"
              >
                + Add Slide
              </button>
            </div>

            {/* Drag-to-Reorder Horizontal Filmstrip */}
            <div className="flex gap-2 overflow-x-auto pb-2">
              {slides.map((s, idx) => (
                <div
                  key={s.id}
                  draggable
                  onDragStart={() => setDraggedSlideIndex(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (draggedSlideIndex !== null && draggedSlideIndex !== idx) {
                      handleReorderSlide(draggedSlideIndex, idx);
                      setDraggedSlideIndex(idx);
                    }
                  }}
                  onDragEnd={() => setDraggedSlideIndex(null)}
                  onClick={() => {
                    setSelectedSlideIndex(idx);
                    const targetTime = slideStartTimesSec[idx];
                    if (typeof targetTime === 'number') {
                      setIsPlaying(false);
                      setCurrentTimeSec(targetTime);
                    }
                  }}
                  className={`group w-20 shrink-0 aspect-[9/16] rounded-lg overflow-hidden border-2 relative cursor-grab active:cursor-grabbing transition-all ${
                    selectedSlideIndex === idx
                      ? 'border-[#10B981] shadow-md ring-2 ring-[#10B981]/20'
                      : s.included
                      ? 'border-slate-200 dark:border-slate-700 opacity-90'
                      : 'border-slate-200 dark:border-slate-800 opacity-40'
                  }`}
                  title="Drag to reorder slide or click to jump playhead"
                >
                  <img src={s.srcUrl} alt={s.name} draggable={false} className="w-full h-full object-cover" />
                  <div className="absolute top-1 left-1 px-1 rounded bg-black/60 text-[9px] font-mono text-white">
                    #{idx + 1}
                  </div>
                  <div className="absolute top-1 right-1 hidden group-hover:flex items-center gap-0.5">
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleReorderSlide(idx, idx - 1);
                        }}
                        className="p-0.5 rounded bg-black/70 text-white hover:bg-[#10B981] cursor-pointer"
                        title="Move left"
                      >
                        <ChevronLeft className="w-2.5 h-2.5" />
                      </button>
                    )}
                    {idx < slides.length - 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleReorderSlide(idx, idx + 1);
                        }}
                        className="p-0.5 rounded bg-black/70 text-white hover:bg-[#10B981] cursor-pointer"
                        title="Move right"
                      >
                        <ChevronRight className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                  <div className="absolute bottom-1 right-1 px-1 rounded bg-black/60 text-[8px] font-mono text-white capitalize">
                    {s.motion.replace('_', ' ')}
                  </div>
                </div>
              ))}
            </div>

            {/* Selected Slide Inspector */}
            {currentSlide && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 dark:text-white">
                    Slide #{selectedSlideIndex + 1}: {currentSlide.name}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSlides((prev) =>
                          prev.map((s, i) =>
                            i === selectedSlideIndex ? { ...s, included: !s.included } : s
                          )
                        )
                      }
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                        currentSlide.included
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {currentSlide.included ? 'Included' : 'Excluded'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSlides((prev) => prev.filter((_, i) => i !== selectedSlideIndex));
                        setSelectedSlideIndex(0);
                      }}
                      className="text-red-500 hover:text-red-600 cursor-pointer"
                      title="Remove slide"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Camera Control (Rendy, Handheld Operator & Ken Burns Motions) */}
                <div className="space-y-1.5">
                  <label className="text-slate-600 dark:text-slate-400 font-medium">Camera Control:</label>
                  <div className="grid grid-cols-5 gap-1 text-[10px]">
                    {(
                      [
                        { id: 'push_in', label: 'Push In' },
                        { id: 'push_back', label: 'Push Back' },
                        { id: 'slide_left', label: 'Slide L' },
                        { id: 'slide_right', label: 'Slide R' },
                        { id: 'parallax_left', label: 'Parallax L' },
                        { id: 'parallax_right', label: 'Parallax R' },
                        { id: 'handheld_walk_in', label: 'Walk In' },
                        { id: 'handheld_walk_back', label: 'Walk Back' },
                        { id: 'handheld_pan_left', label: 'Hand L' },
                        { id: 'handheld_pan_right', label: 'Hand R' },
                        { id: 'handheld_float', label: 'Breathing' },
                        { id: 'orbit_left', label: 'Orbit L' },
                        { id: 'orbit_right', label: 'Orbit R' },
                        { id: 'crash_zoom_in', label: 'Punch In' },
                        { id: 'random', label: 'Auto Mix' },
                      ] as { id: SlideMotion; label: string }[]
                    ).map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() =>
                          setSlides((prev) =>
                            prev.map((s, i) => (i === selectedSlideIndex ? { ...s, motion: cam.id } : s))
                          )
                        }
                        className={`py-1 px-1 rounded-md font-medium cursor-pointer transition-colors ${
                          currentSlide.motion === cam.id
                            ? 'bg-[#10B981] text-white font-bold shadow-sm'
                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-[#10B981]/60'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                  </div>
                  <select
                    value={currentSlide.motion}
                    onChange={(e) => {
                      const motion = e.target.value as SlideMotion;
                      setSlides((prev) =>
                        prev.map((s, i) => (i === selectedSlideIndex ? { ...s, motion } : s))
                      );
                    }}
                    className="w-full p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white cursor-pointer"
                  >
                    <optgroup label="Dolly & Lateral Moves">
                      <option value="push_in">Push In (Smooth dolly forward)</option>
                      <option value="push_back">Push Back (Smooth dolly pull-back)</option>
                      <option value="slide_left">Slide Left (Lateral glide)</option>
                      <option value="slide_right">Slide Right (Lateral glide)</option>
                      <option value="parallax_left">Parallax Left (2.5D depth sweep)</option>
                      <option value="parallax_right">Parallax Right (2.5D depth sweep)</option>
                    </optgroup>
                    <optgroup label="Handheld / Real-Person Camera">
                      <option value="handheld_walk_in">Walk Forward (Handheld push + footsteps)</option>
                      <option value="handheld_walk_back">Walk Back (Handheld pull-back + footsteps)</option>
                      <option value="handheld_pan_left">Handheld Pan Left (Natural operator sweep)</option>
                      <option value="handheld_pan_right">Handheld Pan Right (Natural operator sweep)</option>
                      <option value="handheld_float">Breathing Handheld (Organic hold & sway)</option>
                      <option value="orbit_left">Orbit Arc Left (Gimbal curve + tilt)</option>
                      <option value="orbit_right">Orbit Arc Right (Gimbal curve + tilt)</option>
                      <option value="crash_zoom_in">Punch In (Fast zoom + damped shake)</option>
                    </optgroup>
                    <optgroup label="Classic Ken Burns">
                      <option value="zoom_in">Zoom In (Focus inward)</option>
                      <option value="zoom_out">Zoom Out (Reveal outward)</option>
                      <option value="pan_left">Pan Left (Cinematic drift)</option>
                      <option value="pan_right">Pan Right (Cinematic sweep)</option>
                      <option value="pan_up">Pan Up</option>
                      <option value="pan_down">Pan Down</option>
                    </optgroup>
                    <option value="random">Random Camera</option>
                    <option value="none">None (Static slide)</option>
                  </select>
                </div>

                {/* Optional Burned Caption */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-slate-600 dark:text-slate-400 font-medium">Burned Caption Text:</label>
                    <select
                      value={currentSlide.captionPos || 'bottom'}
                      onChange={(e) => {
                        const pos = e.target.value as CaptionPosition;
                        setSlides((prev) =>
                          prev.map((s, i) => (i === selectedSlideIndex ? { ...s, captionPos: pos } : s))
                        );
                      }}
                      className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <option value="bottom">Bottom</option>
                      <option value="top">Top</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    placeholder="Enter slide caption (burned into video)..."
                    value={currentSlide.captionText || ''}
                    onChange={(e) => {
                      const text = e.target.value;
                      setSlides((prev) =>
                        prev.map((s, i) => (i === selectedSlideIndex ? { ...s, captionText: text } : s))
                      );
                    }}
                    className="w-full p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                  {currentSlide.captionText &&
                    isCaptionInUnsafeZone(currentSlide.captionPos || 'bottom', safeZonePlatform, settings.aspectRatio) && (
                      <div className="flex items-center gap-1.5 text-[10px] text-[#10B981] dark:text-[#FFD400] font-medium pt-0.5">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>Bottom caption overlaps {getSafeZoneMargins(safeZonePlatform, settings.aspectRatio).label} UI. Switch to Top or remove guide warning.</span>
                      </div>
                    )}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Sticky Mobile Bottom Play & Export Command Bar (< lg) */}
      <div className="lg:hidden fixed inset-x-0 bottom-0 z-30 bg-white/95 dark:bg-[#0E1420]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2 shadow-lg">
        <button
          type="button"
          onClick={() => setIsPlaying((p) => !p)}
          disabled={activeSlides.length === 0}
          className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span>{isPlaying ? 'Pause' : 'Play'}</span>
        </button>
        <button
          type="button"
          onClick={handleUndoMotion}
          disabled={historyStack.past.length === 0}
          className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-35 cursor-pointer"
          title="Undo"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleStartRender}
          disabled={isRendering || activeSlides.length === 0}
          className="flex-1 py-2 px-3 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{isRendering ? 'Rendering...' : 'Export MP4'}</span>
        </button>
      </div>

      {/* Non-Blocking Minimizable Export Queue Pill */}
      {exportQueue.length > 0 && (() => {
        const activeJob = exportQueue.find((j) => j.status === 'rendering') || exportQueue[0];
        if (isQueueMinimized) {
          return (
            <div className="fixed bottom-16 lg:bottom-5 right-4 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full shadow-xl px-3.5 py-2 flex items-center gap-2.5 text-xs">
              {activeJob.status === 'rendering' ? (
                <RefreshCw className="w-3.5 h-3.5 text-[#10B981] animate-spin shrink-0" />
              ) : (
                <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              )}
              <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[140px]">
                {activeJob.label}
              </span>
              <span className="font-mono text-[11px] text-[#10B981]">
                {activeJob.status === 'rendering' ? `${activeJob.percentage}%` : activeJob.status.toUpperCase()}
              </span>
              {typeof activeJob.etaSec === 'number' && activeJob.status === 'rendering' && (
                <span className="font-mono text-[10px] text-slate-400">~{activeJob.etaSec}s</span>
              )}
              <button
                type="button"
                onClick={() => setIsQueueMinimized(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                title="Expand Export Queue"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              {activeJob.status === 'rendering' ? (
                <button
                  type="button"
                  onClick={() => abortControllerRef.current?.abort()}
                  className="p-1 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-500 cursor-pointer"
                  title="Cancel Render"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setExportQueue([])}
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
                  title="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        }

        return (
          <div className="fixed bottom-16 lg:bottom-5 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                {isRendering ? (
                  <RefreshCw className="w-4 h-4 text-[#10B981] animate-spin" />
                ) : (
                  <Check className="w-4 h-4 text-emerald-500" />
                )}
                <span className="font-bold text-slate-900 dark:text-white">
                  Export Queue ({exportQueue.length})
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setIsQueueMinimized(true)}
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                  title="Minimize to keep editing"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>
                {!isRendering && (
                  <button
                    type="button"
                    onClick={() => setExportQueue([])}
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
                    title="Clear Queue"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {renderNotice && (
              <p className="text-[10px] text-[#10B981] dark:text-[#FFD400]">{renderNotice}</p>
            )}

            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {exportQueue.map((job) => (
                <div
                  key={job.id}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white truncate">
                      {job.label}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 shrink-0">
                      {job.status === 'rendering'
                        ? `${job.percentage}%${typeof job.etaSec === 'number' ? ` · ~${job.etaSec}s` : ''}`
                        : job.status === 'done'
                        ? 'DONE'
                        : job.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        job.status === 'done'
                          ? 'bg-emerald-500'
                          : job.status === 'error' || job.status === 'cancelled'
                          ? 'bg-rose-500'
                          : 'bg-[#10B981]'
                      }`}
                      style={{ width: `${job.status === 'done' ? 100 : job.percentage}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="truncate">
                      {job.id === activeJob.id && renderProgress
                        ? `${renderProgress.stage} (${renderProgress.currentFrame}/${renderProgress.totalFrames})`
                        : job.stage}
                    </span>
                    {job.status === 'rendering' && (
                      <button
                        type="button"
                        onClick={() => abortControllerRef.current?.abort()}
                        className="text-rose-500 hover:underline font-semibold shrink-0 cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    {job.status === 'done' && job.blob && job.filename && (
                      <button
                        type="button"
                        onClick={() => downloadBlob(job.blob!, job.filename!)}
                        className="text-[#10B981] hover:underline font-semibold shrink-0 cursor-pointer"
                      >
                        Download
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Footer strictly with "VistaroAI by SOLITA SOLUTIONS" */}
      <Footer onNavigate={onNavigate} />
    </div>
  );
};
