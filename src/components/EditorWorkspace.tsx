import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Sliders,
  Maximize,
  Layers,
  Undo,
  Redo,
  RotateCcw,
  Sparkles,
  Download,
  FileArchive,
  Images,
  Plus,
  X,
  Zap,
  RefreshCw,
  Check,
  Film,
  ArrowLeft,
  Sun,
  Moon,
  ChevronDown,
  FileText,
  Upload,
} from 'lucide-react';
import {
  EditorSettings,
  LoadedImage,
  PanelSlice,
  PdfExportOptions,
  ProcessingProgress,
  BatchImageResult,
} from '../types';
import { ControlPanel } from './ControlPanel';
import { ImageCanvas } from './ImageCanvas';
import { PanelResults } from './PanelResults';
import { PdfExportModal } from './PdfExportModal';
import { VideoDrawer } from './VideoDrawer';
import { SwipePreviewModal } from './SwipePreviewModal';
import {
  calculateSlices,
  generatePanelOutputs,
  generateSmartSuggestions,
  detectPictureBordersAsync,
} from '../lib/imageEngine';
import {
  buildPreviewCacheKey,
  getCachedPreviews,
  setCachedPreviews,
  generateFastThumbnails,
  clearPreviewCache,
} from '../lib/previewCache';
import {
  downloadBlob,
  createAndDownloadZip,
  createAndDownloadBatchZip,
  downloadAllPanels,
  createAndDownloadPdf,
} from '../lib/exportUtils';

import { RecentExport } from '../hooks/useRecentExports';

interface EditorWorkspaceProps {
  image: LoadedImage;
  images?: LoadedImage[];
  activeImageIndex?: number;
  onSelectImageIndex?: (index: number) => void;
  onAddImages?: (files: File[]) => void;
  onRemoveImageIndex?: (index: number) => void;
  settings: EditorSettings;
  canUndo: boolean;
  canRedo: boolean;
  onUpdateSettings: (updater: Partial<EditorSettings> | ((prev: EditorSettings) => EditorSettings)) => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  onReplaceImage: () => void;
  onRemoveImage: () => void;
  onToast: (title: string, desc?: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
  onExportSuccess?: (info: Omit<RecentExport, 'id' | 'timestamp'>) => void;
  progress: ProcessingProgress;
  setProgress: React.Dispatch<React.SetStateAction<ProcessingProgress>>;
  onBatchExportZip?: () => Promise<void>;
  onOpenMotionStudio?: (panels: PanelSlice[]) => void;
  onGoHome?: () => void;
}

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  image,
  images = [],
  activeImageIndex = 0,
  onSelectImageIndex,
  onAddImages,
  onRemoveImageIndex,
  settings,
  canUndo,
  canRedo,
  onUpdateSettings,
  onUndo,
  onRedo,
  onReset,
  onReplaceImage,
  onRemoveImage,
  onToast,
  onExportSuccess,
  progress,
  setProgress,
  onBatchExportZip,
  onOpenMotionStudio,
  onGoHome,
}) => {
  // Mobile active bottom sheet tab: 'none' | 'presets' | 'trim' | 'results'
  const [mobileSheet, setMobileSheet] = useState<'none' | 'presets' | 'trim' | 'results'>('none');
  const [canvasTheme, setCanvasTheme] = useState<'dark' | 'light'>('dark');
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [excludedPanelIds, setExcludedPanelIds] = useState<Set<string>>(new Set());
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(true);
  const [isRightSidebarOpen, setIsRightSidebarOpen] = useState(true);
  const [isSwipePreviewOpen, setIsSwipePreviewOpen] = useState(false);

  // Selected panel ID
  const [selectedPanelId, setSelectedPanelId] = useState<string | null>(null);

  // Generated full-resolution panels
  const [generatedPanels, setGeneratedPanels] = useState<PanelSlice[]>([]);
  const isFullResReadyRef = useRef<boolean>(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isVideoDrawerOpen, setIsVideoDrawerOpen] = useState(false);
  const [abortController, setAbortController] = useState<AbortController | null>(null);
  const batchInputRef = useRef<HTMLInputElement>(null);
  const videoControllerRef = useRef<any>(null);

  // Compute live slice boundaries based on current settings
  const currentSlices = useMemo(() => {
    return calculateSlices(image.width, image.height, settings);
  }, [image.width, image.height, settings]);

  // Compute smart suggestions based on image geometry
  const smartSuggestions = useMemo(() => {
    return generateSmartSuggestions(image.width, image.height);
  }, [image.width, image.height]);

  // Perform full-resolution panel generation
  const handleGeneratePanels = useCallback(async () => {
    if (!image) return;

    // Clean up previous blob URLs
    generatedPanels.forEach((p) => {
      if (p.blobUrl) URL.revokeObjectURL(p.blobUrl);
    });

    const controller = new AbortController();
    setAbortController(controller);
    setIsGenerating(true);

    const is8K = settings.enhanceTo8K || settings.resolutionMode === '8k';
    const is4K = !is8K && (settings.enhanceTo4K || settings.resolutionMode === '4k');

    setProgress({
      active: true,
      current: 0,
      total: currentSlices.length,
      percentage: 0,
      stage: is8K
        ? 'Enhancing to 8K Ultra-HD & Slicing Panels...'
        : is4K
        ? 'Enhancing to 4K Ultra-HD & Slicing Panels...'
        : 'Generating High-Resolution Panels...',
      cancellable: true,
    });

    try {
      const results = await generatePanelOutputs(
        image,
        currentSlices,
        settings,
        (prog) => {
          setProgress((prev) => ({
            ...prev,
            current: prog.current,
            total: prog.total,
            percentage: prog.percentage,
          }));
        },
        controller.signal
      );

      setGeneratedPanels(results);
      isFullResReadyRef.current = true;
      setIsGenerating(false);
      setProgress((prev) => ({ ...prev, active: false }));
      onToast(
        is8K
          ? '8K Ultra-HD Panels Ready'
          : is4K
          ? '4K Ultra-HD Panels Ready'
          : 'Panels Generated',
        `Successfully rendered ${results.length} panels in ${
          is8K ? 'enhanced 8K Ultra-HD' : is4K ? 'enhanced 4K UHD' : 'high'
        } resolution.`,
        'success'
      );

      // On mobile switch to results sheet to view outputs
      if (window.innerWidth < 1024) {
        setMobileSheet('results');
      }
    } catch (err: any) {
      setIsGenerating(false);
      setProgress((prev) => ({ ...prev, active: false }));
      if (err?.message !== 'Processing cancelled by user.') {
        onToast('Generation Failed', err?.message || 'Unable to slice image.', 'error');
      } else {
        onToast('Cancelled', 'Panel generation cancelled.', 'info');
      }
    }
  }, [image, currentSlices, settings, generatedPanels, setProgress, onToast]);

  // Cache owns thumbnail blob URL lifecycle (LRU eviction); clear on unmount
  useEffect(() => {
    return () => {
      clearPreviewCache();
    };
  }, []);

  const activePanels = useMemo(
    () => generatedPanels.filter((p) => !excludedPanelIds.has(p.id)),
    [generatedPanels, excludedPanelIds]
  );

  const toggleExcludePanel = useCallback((id: string) => {
    setExcludedPanelIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Smart Auto-Detect handler (finds exact grid layout e.g. 2x3, 3x3, 1x3)
  const autoDetectedImageIdsRef = useRef<Set<string>>(new Set());
  const [isAutoDetecting, setIsAutoDetecting] = useState(false);

  const runSmartAutoDetect = useCallback(
    async (silent = false) => {
      if (!image) return;
      setIsAutoDetecting(true);
      try {
        const res = await detectPictureBordersAsync(image, 14);
        const r = res.suggestedRows || (res.hLines.length + 1);
        const c = res.suggestedCols || (res.vLines.length + 1);
        if (r * c > 1 && r <= 6 && c <= 6) {
          onUpdateSettings({ splitMode: 'grid', rows: r, columns: c });
          if (!silent) {
            onToast(
              'Auto-Detect Complete',
              `Detected ${r} × ${c} (${r * c} slides) grid automatically.`,
              'success'
            );
          }
        } else if (!silent) {
          onToast(
            'Auto-Detect',
            'Could not find clear borders — pick a quick preset like 2×3 or 3×3.',
            'info'
          );
        }
      } catch {
        if (!silent) {
          onToast('Auto-Detect Failed', 'Please choose a grid preset manually.', 'warning');
        }
      } finally {
        setIsAutoDetecting(false);
      }
    },
    [image, onUpdateSettings, onToast]
  );

  // Run Smart Auto-Detect once automatically when a brand-new image loads
  useEffect(() => {
    const key = image?.url || image?.name;
    if (!key) return;
    if (autoDetectedImageIdsRef.current.has(key)) return;
    autoDetectedImageIdsRef.current.add(key);
    const timer = setTimeout(() => {
      void runSmartAutoDetect(true);
    }, 60);
    return () => clearTimeout(timer);
  }, [image?.url, image?.name, runSmartAutoDetect]);

  // Fast cached live slice previews (LRU cache + 360px JPEG thumbnails for instant response)
  useEffect(() => {
    if (!image || currentSlices.length === 0) return;
    const cacheKey = buildPreviewCacheKey(image, settings);
    const cached = getCachedPreviews(cacheKey);
    if (cached) {
      isFullResReadyRef.current = false;
      setGeneratedPanels(cached);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const thumbs = await generateFastThumbnails(image, currentSlices, 360);
        if (!cancelled && thumbs.length > 0) {
          isFullResReadyRef.current = false;
          setCachedPreviews(cacheKey, thumbs);
          setGeneratedPanels(thumbs);
        }
      } catch {
        // Ignore transient cancellation during rapid slider drag
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    image,
    currentSlices,
    settings.splitMode,
    settings.rows,
    settings.columns,
    settings.verticalCount,
    settings.horizontalCount,
    settings.outerMargin,
    settings.horizontalGap,
    settings.verticalGap,
    settings.gapBehavior,
    settings.customVLines,
    settings.customHLines,
  ]);

  // Single panel download
  const handleSendToMotionStudio = useCallback(async () => {
    if (!onOpenMotionStudio) {
      setIsVideoDrawerOpen(true);
      return;
    }
    let panelsToSend = activePanels;
    if (panelsToSend.length === 0) {
      try {
        setIsGenerating(true);
        panelsToSend = await generatePanelOutputs(image, currentSlices, settings);
        setGeneratedPanels(panelsToSend);
      } catch {
        onToast('Motion Handoff Failed', 'Could not slice panels for Motion Studio.', 'error');
        return;
      } finally {
        setIsGenerating(false);
      }
    }
    onOpenMotionStudio(panelsToSend);
  }, [onOpenMotionStudio, activePanels, image, currentSlices, settings, setIsGenerating, onToast]);

  const handleDownloadSingle = useCallback(
    async (panel: PanelSlice) => {
      if (panel.blob) {
        downloadBlob(panel.blob, panel.customName || panel.filename);
        onToast('Panel Downloaded', panel.customName || panel.filename, 'success');
      } else {
        // If not yet generated, generate this single panel on the fly from raw image
        try {
          const single = await generatePanelOutputs(image, [panel], settings);
          if (single[0]?.blob) {
            downloadBlob(single[0].blob, single[0].customName || single[0].filename);
            onToast('Panel Downloaded', single[0].customName || single[0].filename, 'success');
            // Clean up single temporary blobUrl if created
            if (single[0].blobUrl) {
              setTimeout(() => URL.revokeObjectURL(single[0].blobUrl!), 1000);
            }
          }
        } catch (e) {
          onToast('Download Failed', 'Could not export panel.', 'error');
        }
      }
    },
    [image, settings, onToast]
  );

  // Download all panels
  const handleDownloadAll = useCallback(async () => {
    let panelsToDownload = activePanels;
    if (panelsToDownload.length === 0 || !isFullResReadyRef.current) {
      try {
        panelsToDownload = await generatePanelOutputs(image, currentSlices, settings);
        isFullResReadyRef.current = true;
        setGeneratedPanels(panelsToDownload);
      } catch (e) {
        onToast('Download Failed', 'Could not generate panels.', 'error');
        return;
      }
    }

    onToast('Downloading Files', `Saving ${panelsToDownload.length} panels...`, 'info');
    await downloadAllPanels(panelsToDownload);
    onToast('Downloads Complete', 'All files saved.', 'success');
  }, [activePanels, image, currentSlices, settings, onToast]);

  // Download ZIP
  const handleDownloadZip = useCallback(async () => {
    let panelsToZip = activePanels;
    if (panelsToZip.length === 0 || !isFullResReadyRef.current) {
      try {
        setIsGenerating(true);
        setProgress({
          active: true,
          current: 0,
          total: currentSlices.length,
          percentage: 0,
          stage: 'Rendering Panels for ZIP...',
          cancellable: false,
        });

        panelsToZip = await generatePanelOutputs(image, currentSlices, settings, (prog) => {
          setProgress((prev) => ({
            ...prev,
            current: prog.current,
            total: prog.total,
            percentage: prog.percentage,
          }));
        });
        isFullResReadyRef.current = true;
        setGeneratedPanels(panelsToZip);
      } catch (e) {
        setIsGenerating(false);
        setProgress((prev) => ({ ...prev, active: false }));
        onToast('Export Failed', 'Could not render panels.', 'error');
        return;
      }
    }

    setProgress({
      active: true,
      current: 0,
      total: panelsToZip.length,
      percentage: 0,
      stage: 'Compressing ZIP Archive...',
      cancellable: false,
    });

    try {
      const cleanBaseName = image.name.replace(/\.[^/.]+$/, '') || 'image';
      const zipBase = settings.namingPrefix.trim() || `${cleanBaseName}_split`;
      const zipName = zipBase.endsWith('.zip') ? zipBase : `${zipBase}.zip`;

      await createAndDownloadZip(panelsToZip, zipName, (percent) => {
        setProgress((prev) => ({
          ...prev,
          percentage: percent,
        }));
      });

      setIsGenerating(false);
      setProgress((prev) => ({ ...prev, active: false }));
      onToast('ZIP Exported', `Saved ${zipName}`, 'success');

      // Generate lightweight thumbnail previews for the Dashboard hover preview
      const thumbs: string[] = [];
      try {
        const previewSlices = panelsToZip.slice(0, 9);
        for (const p of previewSlices) {
          if (p.sourceWidth > 0 && p.sourceHeight > 0 && image.imgElement) {
            const canvas = document.createElement('canvas');
            const targetW = 120;
            const targetH = Math.max(1, Math.round(targetW * (p.sourceHeight / p.sourceWidth)));
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(
                image.imgElement,
                p.sourceX,
                p.sourceY,
                p.sourceWidth,
                p.sourceHeight,
                0,
                0,
                targetW,
                targetH
              );
              thumbs.push(canvas.toDataURL('image/jpeg', 0.65));
            }
          }
        }
      } catch (thumbErr) {
        // Safe fallback if canvas tainted or unavailable
      }

      const resLabel = settings.enhanceTo8K || settings.resolutionMode === '8k'
        ? '8K Ultra-HD'
        : settings.enhanceTo4K || settings.resolutionMode === '4k'
        ? '4K Ultra-HD'
        : 'Native';

      onExportSuccess?.({
        filename: zipName,
        count: panelsToZip.length,
        rows: settings.splitMode === 'grid' ? settings.rows : undefined,
        columns: settings.splitMode === 'grid' ? settings.columns : undefined,
        mode: settings.splitMode,
        resolution: resLabel,
        thumbnails: thumbs,
        slices: panelsToZip.slice(0, 9).map((p) => ({
          index: p.index,
          name: p.filename,
          width: p.outputWidth,
          height: p.outputHeight,
        })),
      });
    } catch (e) {
      setIsGenerating(false);
      setProgress((prev) => ({ ...prev, active: false }));
      onToast('ZIP Failed', 'Could not create archive.', 'error');
    }
  }, [generatedPanels, image, currentSlices, settings, setProgress, onToast, onExportSuccess]);

  const handleBatchExportZip = useCallback(async () => {
    if (onBatchExportZip) {
      return onBatchExportZip();
    }

    const listToProcess = images && images.length > 0 ? images : [image];
    if (listToProcess.length === 0) return;

    const controller = new AbortController();
    setAbortController(controller);
    setIsGenerating(true);

    const totalImages = listToProcess.length;
    const batchOutputs: BatchImageResult[] = [];
    const is8K = settings.enhanceTo8K || settings.resolutionMode === '8k';
    const is4K = !is8K && (settings.enhanceTo4K || settings.resolutionMode === '4k');
    const resLabel = is8K ? '8K Ultra-HD' : is4K ? '4K Ultra-HD' : 'native';

    try {
      for (let imgIndex = 0; imgIndex < totalImages; imgIndex++) {
        if (controller.signal.aborted) {
          throw new Error('Batch processing cancelled by user.');
        }

        const currentImg = listToProcess[imgIndex];
        const imgSlices = calculateSlices(currentImg.width, currentImg.height, settings);

        setProgress({
          active: true,
          current: imgIndex + 1,
          total: totalImages,
          percentage: Math.round((imgIndex / totalImages) * 100),
          stage: `Processing image ${imgIndex + 1} of ${totalImages}: "${currentImg.name}" (${imgSlices.length} slices, ${resLabel})...`,
          cancellable: true,
        });

        const renderedPanels = await generatePanelOutputs(
          currentImg,
          imgSlices,
          settings,
          (prog) => {
            const currentImgFraction = (prog.percentage || 0) / 100;
            const overallPercentage = Math.min(
              94,
              Math.round(((imgIndex + currentImgFraction) / totalImages) * 100)
            );
            setProgress((prev) => ({
              ...prev,
              percentage: overallPercentage,
            }));
          },
          controller.signal
        );

        batchOutputs.push({
          imageName: currentImg.name,
          panels: renderedPanels,
        });
      }

      // Final ZIP packaging into a single archive
      setProgress({
        active: true,
        current: totalImages,
        total: totalImages,
        percentage: 95,
        stage: `Packaging all slices into a single unified ZIP archive...`,
        cancellable: false,
      });

      const zipBase = settings.namingPrefix.trim() || 'vistaroai_batch_export';
      const zipName = zipBase.endsWith('.zip') ? zipBase : `${zipBase}.zip`;

      await createAndDownloadBatchZip(batchOutputs, zipName, (percent) => {
        setProgress((prev) => ({
          ...prev,
          percentage: 95 + Math.round(percent * 0.05),
        }));
      });

      setIsGenerating(false);
      setProgress((prev) => ({ ...prev, active: false }));
      const totalSlices = batchOutputs.reduce((acc, item) => acc + item.panels.length, 0);
      onToast(
        'Batch Export Complete',
        `Successfully saved ${totalSlices} slices from ${totalImages} images into "${zipName}".`,
        'success'
      );
    } catch (err: any) {
      setIsGenerating(false);
      setProgress((prev) => ({ ...prev, active: false }));
      if (err?.message !== 'Batch processing cancelled by user.') {
        onToast('Batch Export Failed', err?.message || 'Could not export batch.', 'error');
      } else {
        onToast('Export Cancelled', 'Batch processing was cancelled.', 'info');
      }
    }
  }, [images, image, settings, setProgress, onToast]);

  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);

  const handleOpenPdfModal = useCallback(() => {
    setIsPdfModalOpen(true);
  }, []);

  const handleExportPdf = useCallback(
    async (pdfOptions: PdfExportOptions) => {
      setIsPdfModalOpen(false);
      setIsGenerating(true);

      let panelsToPdf = generatedPanels;
      if (panelsToPdf.length === 0 || panelsToPdf.length !== currentSlices.length) {
        try {
          setProgress({
            active: true,
            current: 0,
            total: currentSlices.length,
            percentage: 0,
            stage: 'Rendering Panels for PDF...',
            cancellable: false,
          });

          panelsToPdf = await generatePanelOutputs(image, currentSlices, settings, (prog) => {
            setProgress((prev) => ({
              ...prev,
              current: prog.current,
              total: prog.total,
              percentage: prog.percentage,
            }));
          });
          setGeneratedPanels(panelsToPdf);
        } catch (e) {
          setIsGenerating(false);
          setProgress((prev) => ({ ...prev, active: false }));
          onToast('Export Failed', 'Could not render panels for PDF.', 'error');
          return;
        }
      }

      setProgress({
        active: true,
        current: 0,
        total: panelsToPdf.length,
        percentage: 0,
        stage: 'Compiling PDF Document...',
        cancellable: false,
      });

      try {
        const cleanBaseName = image.name.replace(/\.[^/.]+$/, '') || 'image';
        const pdfBase = settings.namingPrefix.trim() || `${cleanBaseName}_split`;
        const pdfFileName = pdfBase.endsWith('.pdf') ? pdfBase : `${pdfBase}.pdf`;

        await createAndDownloadPdf(panelsToPdf, pdfFileName, pdfOptions, (percent) => {
          setProgress((prev) => ({
            ...prev,
            percentage: percent,
          }));
        });

        setIsGenerating(false);
        setProgress((prev) => ({ ...prev, active: false }));
        onToast('PDF Exported', `Saved ${pdfFileName}`, 'success');
      } catch (e) {
        setIsGenerating(false);
        setProgress((prev) => ({ ...prev, active: false }));
        onToast('PDF Failed', 'Could not create PDF document.', 'error');
      }
    },
    [generatedPanels, image, currentSlices, settings, setProgress, onToast]
  );

  // Handle panel rename
  const handleRenamePanel = (id: string, newName: string) => {
    setGeneratedPanels((prev) =>
      prev.map((p) => (p.id === id ? { ...p, customName: newName, filename: newName } : p))
    );
    onToast('Panel Renamed', newName, 'info');
  };

  // Keyboard Shortcuts Listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+Z or Cmd+Z
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (canUndo) {
          onUndo();
          onToast('Undo', 'Reverted previous split settings.', 'info');
        }
      }
      // Ctrl+Shift+Z or Cmd+Shift+Z or Ctrl+Y
      else if (
        ((e.ctrlKey || e.metaKey) && e.key === 'z' && e.shiftKey) ||
        ((e.ctrlKey || e.metaKey) && e.key === 'y')
      ) {
        e.preventDefault();
        if (canRedo) {
          onRedo();
          onToast('Redo', 'Restored split settings.', 'info');
        }
      }
      // Ctrl+S / Cmd+S or Ctrl+E / Cmd+E -> Export ZIP
      else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key.toLowerCase() === 'e')) {
        e.preventDefault();
        handleDownloadZip();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canUndo, canRedo, onUndo, onRedo, handleDownloadZip, onToast]);

  const isDarkCanvas = canvasTheme === 'dark';

  return (
    <div
      className={`h-[calc(100dvh-52px)] min-h-0 w-full flex flex-col overflow-hidden transition-colors ${
        isDarkCanvas ? 'bg-[#041812] text-[#F4F9F6]' : 'bg-[#F4F9F6] text-[#062C22]'
      }`}
    >
      {/* Clean 52px Top Studio Bar */}
      <div
        className={`h-[52px] px-3 sm:px-5 border-b flex items-center justify-between gap-2 sm:gap-4 select-none shrink-0 text-xs transition-colors ${
          isDarkCanvas
            ? 'bg-[#07221B] border-[#10B981]/20 text-[#F4F9F6]'
            : 'bg-white border-[#D9EAE2] text-[#062C22]'
        }`}
      >
        {/* Left: Home + Editable Filename + Source Resolution Pill */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => (onGoHome ? onGoHome() : window.history.back())}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
              isDarkCanvas ? 'hover:bg-white/10 text-[#8FB0A3] hover:text-white' : 'hover:bg-[#F4F9F6] text-[#4A6B5E] hover:text-[#062C22]'
            }`}
            title="Back to Home"
            aria-label="Back to Home"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <input
            type="text"
            value={settings.namingPrefix}
            onChange={(e) => onUpdateSettings({ namingPrefix: e.target.value })}
            aria-label="Project filename prefix"
            className={`w-24 sm:w-36 px-2 py-1 rounded-lg text-xs font-semibold border outline-none transition-colors ${
              isDarkCanvas
                ? 'bg-[#041812] border-[#10B981]/25 text-[#F4F9F6] focus:border-[#00E676]'
                : 'bg-[#F4F9F6] border-[#D9EAE2] text-[#062C22] focus:border-[#10B981]'
            }`}
          />

          <span
            className={`hidden md:inline-flex px-2 py-1 rounded-md font-mono text-[11px] border shrink-0 ${
              isDarkCanvas
                ? 'bg-[#041812] border-[#10B981]/20 text-[#8FB0A3]'
                : 'bg-[#F4F9F6] border-[#D9EAE2] text-[#4A6B5E]'
            }`}
          >
            {image.width} × {image.height} px
          </span>

          <div className="hidden xl:flex items-center gap-1 ml-1">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              className="p-1.5 rounded-lg hover:bg-[#10B981]/15 disabled:opacity-30 cursor-pointer"
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              className="p-1.5 rounded-lg hover:bg-[#10B981]/15 disabled:opacity-30 cursor-pointer"
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
            >
              <Redo className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Mode Switcher Pill */}
        <div
          className={`hidden md:flex items-center gap-0.5 p-1 rounded-full border text-[11px] font-semibold ${
            isDarkCanvas
              ? 'bg-[#041812] border-[#10B981]/25'
              : 'bg-[#F4F9F6] border-[#D9EAE2]'
          }`}
        >
          <button
            type="button"
            onClick={() => onUpdateSettings({ splitMode: 'grid' })}
            className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${
              settings.splitMode !== 'vertical'
                ? 'bg-[#00E676] text-[#041812] font-bold'
                : isDarkCanvas
                ? 'text-[#8FB0A3] hover:text-white'
                : 'text-[#4A6B5E] hover:text-[#062C22]'
            }`}
          >
            Grid Slicer
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ splitMode: 'vertical', verticalCount: 3 })}
            className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${
              settings.splitMode === 'vertical'
                ? 'bg-[#00E676] text-[#041812] font-bold'
                : isDarkCanvas
                ? 'text-[#8FB0A3] hover:text-white'
                : 'text-[#4A6B5E] hover:text-[#062C22]'
            }`}
          >
            Seamless Panorama
          </button>
          <button
            type="button"
            onClick={handleSendToMotionStudio}
            className={`px-3 py-1 rounded-full transition-colors cursor-pointer flex items-center gap-1 ${
              isDarkCanvas
                ? 'text-[#8FB0A3] hover:text-[#00E676]'
                : 'text-[#4A6B5E] hover:text-[#062C22]'
            }`}
          >
            <Film className="w-3 h-3" />
            <span>Motion Studio</span>
          </button>
        </div>

        {/* Right: Canvas Light/Dark Toggle, Replace Image, Split Primary Export CTA */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void runSmartAutoDetect(false)}
            disabled={isAutoDetecting}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-[#00E676]/50 text-[#00E676] bg-[#00E676]/10 hover:bg-[#00E676]/20 transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
            title="Auto-detect grid lines"
          >
            <Sparkles className={`w-3.5 h-3.5 ${isAutoDetecting ? 'animate-spin' : ''}`} />
            <span>{isAutoDetecting ? 'Detecting...' : 'Auto'}</span>
          </button>

          <button
            type="button"
            onClick={() => setCanvasTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
              isDarkCanvas
                ? 'bg-[#041812] border-[#10B981]/25 text-[#FFD400] hover:border-[#00E676]'
                : 'bg-[#F4F9F6] border-[#D9EAE2] text-[#062C22] hover:border-[#10B981]'
            }`}
            title={`Switch canvas to ${isDarkCanvas ? 'Light' : 'Dark'} backdrop`}
            aria-label="Toggle Canvas Light or Dark Backdrop"
          >
            {isDarkCanvas ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onReplaceImage}
            className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              isDarkCanvas
                ? 'bg-[#041812] border-[#10B981]/25 text-[#F4F9F6] hover:border-[#00E676]'
                : 'bg-[#F4F9F6] border-[#D9EAE2] text-[#062C22] hover:border-[#10B981]'
            }`}
            title="Replace source image"
          >
            <Upload className="w-3.5 h-3.5 text-[#10B981]" />
            <span className="hidden lg:inline">Replace Image</span>
          </button>

          {/* Split Primary Export Button (.ZIP + Dropdown for LinkedIn PDF & All PNGs) */}
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={images.length > 1 ? handleBatchExportZip : handleDownloadZip}
              disabled={isGenerating}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-l-lg text-xs font-bold bg-[#00E676] hover:bg-[#10B981] text-[#041812] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              title="Export .ZIP (Ctrl/Cmd + E)"
            >
              <FileArchive className="w-3.5 h-3.5" />
              <span>{images.length > 1 ? `ZIP (${images.length})` : 'Export .ZIP'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsExportMenuOpen((v) => !v)}
              aria-label="More export options"
              className="px-1.5 py-1.5 rounded-r-lg border-l border-[#041812]/20 bg-[#00E676] hover:bg-[#10B981] text-[#041812] transition-colors cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {isExportMenuOpen && (
              <div
                onClick={() => setIsExportMenuOpen(false)}
                className="absolute right-0 top-full mt-1.5 w-48 rounded-xl bg-[#07221B] border border-[#10B981]/30 shadow-2xl p-1.5 z-50 text-xs text-[#F4F9F6]"
              >
                <button
                  type="button"
                  onClick={handleOpenPdfModal}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[#041812] transition-colors cursor-pointer font-medium"
                >
                  <FileText className="w-3.5 h-3.5 text-[#00E676]" />
                  <span>Export LinkedIn PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadAll}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[#041812] transition-colors cursor-pointer font-medium"
                >
                  <Download className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Download All PNGs</span>
                </button>
                <button
                  type="button"
                  onClick={onReset}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[#041812] text-[#8FB0A3] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Grid</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Batch Image Management Strip (Shown when multiple images are loaded or expanded) */}
      {images.length > 1 && (
        <div className="h-10 px-3 sm:px-6 bg-gray-50/90 dark:bg-[#0E131F] border-b border-gray-200 dark:border-[#1F2937] flex items-center justify-between gap-3 overflow-x-auto select-none shrink-0 transition-colors">
          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold font-mono bg-[#10B981]/15 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-[#10B981]/25 dark:border-blue-800">
              <Images className="w-3.5 h-3.5" />
              BATCH ({images.length})
            </span>
          </div>

          {/* Horizontal Image Thumbnails Strip */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 flex-1 max-w-3xl">
            {images.map((img, idx) => {
              const isActive = idx === activeImageIndex;
              return (
                <div
                  key={`${img.name}-${idx}`}
                  onClick={() => onSelectImageIndex && onSelectImageIndex(idx)}
                  className={`group flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-all shrink-0 border ${
                    isActive
                      ? 'bg-white dark:bg-[#1F2937] text-[#10B981] dark:text-[#00E676] border-[#00E676] shadow-xs font-semibold'
                      : 'bg-white/60 dark:bg-[#161B22] text-gray-600 dark:text-gray-400 border-gray-200 dark:border-[#30363D] hover:border-gray-300 dark:hover:border-gray-600'
                  }`}
                  title={`Switch active preview to ${img.name} (${img.width}×${img.height}px)`}
                >
                  {img.url ? (
                    <img src={img.url} alt="" className="w-4 h-4 object-cover rounded shrink-0" />
                  ) : (
                    <span className="w-4 h-4 rounded bg-gray-200 dark:bg-gray-700 flex items-center justify-center text-[9px] font-bold">
                      {idx + 1}
                    </span>
                  )}
                  <span className="truncate max-w-[100px] sm:max-w-[130px]">{img.name}</span>
                  <span className="text-[10px] font-mono text-gray-400 dark:text-gray-500">
                    {img.width}×{img.height}
                  </span>
                  {images.length > 1 && onRemoveImageIndex && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveImageIndex(idx);
                      }}
                      className="p-0.5 rounded text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors ml-0.5"
                      title={`Remove ${img.name} from batch`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* Add more images button */}
            {onAddImages && (
              <>
                <input
                  ref={batchInputRef}
                  type="file"
                  accept="image/png, image/jpeg, image/webp, image/jpg, image/avif"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      onAddImages(Array.from(e.target.files));
                      e.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => batchInputRef.current?.click()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-[#1F2937] hover:bg-gray-100 dark:hover:bg-[#2D3748] border border-dashed border-gray-300 dark:border-gray-600 transition-colors shrink-0"
                  title="Add more images to this batch"
                >
                  <Plus className="w-3 h-3 text-[#10B981]" />
                  <span>Add Images</span>
                </button>
              </>
            )}
          </div>

          {/* Right side batch helper & quick download all */}
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <span className="hidden lg:inline text-[11px] text-gray-500 dark:text-gray-400 font-mono">
              Settings applied across batch
            </span>
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleBatchExportZip}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#10B981] hover:bg-[#059669] text-white font-semibold text-xs shadow-xs transition-all active:scale-95 disabled:opacity-50"
              title="Download all slices from all images in this batch as a single ZIP archive"
            >
              <FileArchive className="w-3.5 h-3.5 text-amber-200" />
              <span>Download All as Zip</span>
              <span className="px-1 py-0.2 rounded bg-black/25 text-[10px] font-mono font-bold">
                {images.length}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Main 3-Column Workspace Area */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden relative">
        {/* Left Column: 280px Inspector Rail (Desktop) */}
        {isLeftSidebarOpen && (
          <div
            className={`hidden lg:block w-[280px] shrink-0 h-full border-r transition-all ${
              isDarkCanvas ? 'border-[#10B981]/20 bg-[#07221B]' : 'border-[#D9EAE2] bg-white'
            }`}
          >
            <ControlPanel
              image={image}
              batchCount={images.length}
              settings={settings}
              smartSuggestions={smartSuggestions}
              sliceCount={currentSlices.length}
              isGenerating={isGenerating}
              onUpdateSettings={onUpdateSettings}
              onGenerate={handleGeneratePanels}
              onReplaceImage={onReplaceImage}
              onRemoveImage={onRemoveImage}
              onToast={onToast}
              canvasTheme={canvasTheme}
            />
          </div>
        )}

        {/* Center Column: Live Interactive Canvas (always >=55% viewport height on mobile) */}
        <div
          className={`flex-1 min-h-[55%] h-full relative transition-colors ${
            isDarkCanvas ? 'bg-[#041812]' : 'bg-[#F4F9F6]'
          }`}
        >
          <ImageCanvas
            image={image}
            settings={settings}
            slices={currentSlices}
            selectedPanelId={selectedPanelId}
            onSelectPanel={(id) => setSelectedPanelId(id)}
            onUpdateSettings={onUpdateSettings}
            canvasTheme={canvasTheme}
            onOpenSwipePreview={() => setIsSwipePreviewOpen(true)}
          />
        </div>

        {/* Mobile Bottom Drawer Sheet (Presets / Trim / Preview & Export) */}
        {mobileSheet !== 'none' && (
          <div
            className={`lg:hidden h-[42vh] shrink-0 border-t overflow-y-auto z-30 ${
              isDarkCanvas ? 'bg-[#07221B] border-[#10B981]/25' : 'bg-white border-[#D9EAE2]'
            }`}
          >
            {mobileSheet === 'results' ? (
              <PanelResults
                panels={generatedPanels}
                sourceImage={image}
                selectedPanelId={selectedPanelId}
                isGenerating={isGenerating}
                batchCount={images.length}
                onBatchDownloadZip={handleBatchExportZip}
                onSelectPanel={(id) => setSelectedPanelId(id)}
                onDownloadSingle={handleDownloadSingle}
                onDownloadAll={handleDownloadAll}
                onDownloadZip={handleDownloadZip}
                onDownloadPdf={handleOpenPdfModal}
                onOpenVideo={handleSendToMotionStudio}
                onReorderPanels={(reordered) => setGeneratedPanels(reordered)}
                onRenamePanel={handleRenamePanel}
                onGenerate={handleGeneratePanels}
                onCloseMobile={() => setMobileSheet('none')}
                excludedPanelIds={excludedPanelIds}
                onToggleExcludePanel={toggleExcludePanel}
                canvasTheme={canvasTheme}
              />
            ) : (
              <ControlPanel
                image={image}
                batchCount={images.length}
                settings={settings}
                smartSuggestions={smartSuggestions}
                sliceCount={currentSlices.length}
                isGenerating={isGenerating}
                onUpdateSettings={onUpdateSettings}
                onGenerate={handleGeneratePanels}
                onReplaceImage={onReplaceImage}
                onRemoveImage={onRemoveImage}
                onToast={onToast}
                onCloseMobile={() => setMobileSheet('none')}
                canvasTheme={canvasTheme}
              />
            )}
          </div>
        )}

        {/* Right Column: Smart Export Drawer (Desktop) */}
        {isRightSidebarOpen && (
          <div
            className={`hidden lg:block w-[310px] shrink-0 h-full border-l transition-all ${
              isDarkCanvas ? 'border-[#10B981]/20 bg-[#07221B]' : 'border-[#D9EAE2] bg-white'
            }`}
          >
            <PanelResults
              panels={generatedPanels}
              sourceImage={image}
              selectedPanelId={selectedPanelId}
              isGenerating={isGenerating}
              batchCount={images.length}
              onBatchDownloadZip={handleBatchExportZip}
              onSelectPanel={(id) => setSelectedPanelId(id)}
              onDownloadSingle={handleDownloadSingle}
              onDownloadAll={handleDownloadAll}
              onDownloadZip={handleDownloadZip}
              onDownloadPdf={handleOpenPdfModal}
              onOpenVideo={handleSendToMotionStudio}
              onReorderPanels={(reordered) => setGeneratedPanels(reordered)}
              onRenamePanel={handleRenamePanel}
              onGenerate={handleGeneratePanels}
              excludedPanelIds={excludedPanelIds}
              onToggleExcludePanel={toggleExcludePanel}
              canvasTheme={canvasTheme}
            />
          </div>
        )}
      </div>

      {/* PDF Export Modal */}
      <PdfExportModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        onExport={handleExportPdf}
        isExporting={isGenerating}
        panelCount={generatedPanels.length > 0 ? generatedPanels.length : currentSlices.length}
      />

      {/* Interactive Instagram Swipe Preview Modal */}
      <SwipePreviewModal
        isOpen={isSwipePreviewOpen}
        onClose={() => setIsSwipePreviewOpen(false)}
        panels={generatedPanels.length > 0 ? generatedPanels : currentSlices}
        sourceImage={image}
        onDownloadAll={handleDownloadZip}
      />

      {/* Video Storyboard Slideshow Drawer */}
      <VideoDrawer
        isOpen={isVideoDrawerOpen}
        onClose={() => setIsVideoDrawerOpen(false)}
        panels={generatedPanels.length > 0 ? generatedPanels : currentSlices}
        onToast={onToast}
        registerVideoController={(controller) => {
          videoControllerRef.current = controller;
        }}
      />

      {/* Bottom Minimalist Status Bar (Desktop) */}
      <footer
        className={`h-7 px-4 border-t hidden lg:flex items-center justify-between text-[11px] font-mono select-none shrink-0 transition-colors ${
          isDarkCanvas
            ? 'bg-[#07221B] border-[#10B981]/20 text-[#8FB0A3]'
            : 'bg-white border-[#D9EAE2] text-[#4A6B5E]'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#00E676] animate-pulse" />
            <span className="font-semibold text-[#00E676]">READY</span>
          </div>
          <span className="opacity-30">|</span>
          <span className="truncate max-w-[200px]">{image.name}</span>
          <span>({image.width} × {image.height}px)</span>
        </div>

        <div className="flex items-center gap-4">
          <span>{settings.outputFormat.toUpperCase()} ({settings.quality}%)</span>
          <span className="opacity-30">|</span>
          <span>{currentSlices.length} SLICES</span>
          <span className="opacity-30">|</span>
          <span className="text-[#10B981] font-semibold">100% CLIENT-SIDE</span>
        </div>
      </footer>

      {/* Mobile 3-Tab Bottom Bar (< 768px / < lg) — always visible above Chrome mobile toolbar */}
      <div
        className={`lg:hidden sticky bottom-0 border-t px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid grid-cols-3 gap-1.5 z-40 shrink-0 ${
          isDarkCanvas ? 'bg-[#07221B] border-[#10B981]/25' : 'bg-white border-[#D9EAE2]'
        }`}
      >
        <button
          type="button"
          onClick={() => setMobileSheet((s) => (s === 'presets' ? 'none' : 'presets'))}
          className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            mobileSheet === 'presets'
              ? 'bg-[#00E676] text-[#041812]'
              : isDarkCanvas
              ? 'bg-[#041812] text-[#F4F9F6]'
              : 'bg-[#F4F9F6] text-[#062C22]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Presets</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileSheet((s) => (s === 'trim' ? 'none' : 'trim'))}
          className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            mobileSheet === 'trim'
              ? 'bg-[#00E676] text-[#041812]'
              : isDarkCanvas
              ? 'bg-[#041812] text-[#F4F9F6]'
              : 'bg-[#F4F9F6] text-[#062C22]'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Trim</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileSheet((s) => (s === 'results' ? 'none' : 'results'))}
          className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            mobileSheet === 'results'
              ? 'bg-[#00E676] text-[#041812]'
              : isDarkCanvas
              ? 'bg-[#041812] text-[#F4F9F6]'
              : 'bg-[#F4F9F6] text-[#062C22]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Export ({activePanels.length || currentSlices.length})</span>
        </button>
      </div>
    </div>
  );
};
