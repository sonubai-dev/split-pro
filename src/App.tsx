import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Scissors, PlusCircle } from 'lucide-react';
import { AppHeader } from './components/AppHeader';
import { LandingPage } from './components/LandingPage';
import { ToastContainer } from './components/ToastContainer';
import { PwaUpdateToast } from './components/PwaUpdateToast';
import { useAuth } from './hooks/useAuth';
import { useImageLoader } from './hooks/useImageLoader';
import { useEditorHistory, DEFAULT_SETTINGS } from './hooks/useEditorHistory';
import { useToast } from './hooks/useToast';
import { useRecentExports, RecentExport } from './hooks/useRecentExports';
import { PanelSlice, ProcessingProgress, BatchImageResult } from './types';
import { calculateSlices, generatePanelOutputs } from './lib/imageEngine';
import { AppView, parseViewFromHash, viewToHash } from './lib/viewRouter';
import { syncEditorSettingsToCloud, fetchCloudEditorSettings } from './lib/firestoreService';

// Lazy-loaded Views and Modals
const MotionVideoStudio = lazy(() =>
  import('./components/MotionVideoStudio').then((m) => ({ default: m.MotionVideoStudio }))
);
const EditorWorkspace = lazy(() =>
  import('./components/EditorWorkspace').then((m) => ({ default: m.EditorWorkspace }))
);
const ProcessingModal = lazy(() =>
  import('./components/ProcessingModal').then((m) => ({ default: m.ProcessingModal }))
);
const LargeImageModal = lazy(() =>
  import('./components/LargeImageModal').then((m) => ({ default: m.LargeImageModal }))
);
const KeyboardShortcutsModal = lazy(() =>
  import('./components/KeyboardShortcutsModal').then((m) => ({ default: m.KeyboardShortcutsModal }))
);
const RecentExportsDrawer = lazy(() =>
  import('./components/RecentExportsDrawer').then((m) => ({ default: m.RecentExportsDrawer }))
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const ApiKeysModal = lazy(() =>
  import('./components/ApiKeysModal').then((m) => ({ default: m.ApiKeysModal }))
);
const MissCallHub = lazy(() =>
  import('./components/misscall/MissCallHub').then((m) => ({ default: m.MissCallHub }))
);

const ViewLoadingFallback: React.FC = () => (
  <div className="flex-1 flex items-center justify-center min-h-[60vh] bg-[#F4F9F6] dark:bg-[#041812]">
    <div className="flex flex-col items-center gap-3">
      <div className="w-8 h-8 border-2 border-[#10B981] border-t-transparent rounded-full animate-spin" />
      <span className="text-xs font-mono text-[#4A6B5E] dark:text-[#8FB0A3]">Loading Studio View...</span>
    </div>
  </div>
);

export default function App() {
  // Theme management with localStorage persistence (defaults to light mode)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('precision_split_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('precision_split_theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const { toasts, addToast, removeToast } = useToast();

  // Optional Firebase Authentication (no database, 100% free studio access forever)
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const {
    user,
    userProfile,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resetPassword: authResetPassword,
    logOut,
  } = useAuth();

  // Modal & cloud-synced exports state (localStorage/IndexedDB for guests, Firestore when signed in)
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isRecentExportsOpen, setIsRecentExportsOpen] = useState(false);
  const [isApiKeysOpen, setIsApiKeysOpen] = useState(false);
  const { recentExports, addRecentExport, clearRecentExports } = useRecentExports(user?.uid);

  // Sync user editor theme preference with Firestore when signed in
  useEffect(() => {
    if (!user?.uid) return;
    let cancelled = false;
    fetchCloudEditorSettings(user.uid).then((cloudSettings) => {
      if (cancelled || !cloudSettings) return;
      if (cloudSettings.theme === 'dark' || cloudSettings.theme === 'light') {
        setTheme(cloudSettings.theme);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) return;
    void syncEditorSettingsToCloud(user.uid, { theme });
  }, [user?.uid, theme]);

  // View routing synced with URL hash: 'home' | 'slicer' | 'video'
  const [currentView, setCurrentView] = useState<AppView>(() =>
    typeof window !== 'undefined' ? parseViewFromHash(window.location.hash) : 'home'
  );

  const [motionHandoffPanels, setMotionHandoffPanels] = useState<PanelSlice[]>([]);
  const [motionHandoffNonce, setMotionHandoffNonce] = useState<number>(0);

  const navigateToView = useCallback((target: AppView) => {
    setCurrentView(target);
    if (typeof window !== 'undefined') {
      const nextHash = viewToHash(target);
      if (window.location.hash !== nextHash) {
        window.location.hash = nextHash;
      }
    }
    return true;
  }, []);

  const handleOpenMotionStudioWithPanels = useCallback(
    (panels: PanelSlice[]) => {
      if (panels.length > 0) {
        setMotionHandoffPanels(panels);
        setMotionHandoffNonce((n) => n + 1);
      }
      navigateToView('video');
    },
    [navigateToView]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => {
      setCurrentView(parseViewFromHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const [progress, setProgress] = useState<ProcessingProgress>({
    active: false,
    current: 0,
    total: 0,
    percentage: 0,
    stage: '',
    cancellable: true,
  });

  // Editor settings & history
  const {
    settings,
    updateSettings,
    undo,
    redo,
    resetSettings,
    canUndo,
    canRedo,
  } = useEditorHistory(DEFAULT_SETTINGS);

  // Image loading hook
  const {
    image,
    images,
    activeImageIndex,
    setActiveImageIndex,
    error,
    isLargeImageWarning,
    pendingDimensions,
    loadImageFromFile,
    loadImagesFromFiles,
    removeImageAtIndex,
    loadImageFromUrl,
    acceptLargeImage,
    resizeAndAcceptLargeImage,
    clearImage,
    setError,
  } = useImageLoader((loaded, totalCount) => {
    updateSettings({
      enhanceTo8K: true,
      enhanceTo4K: false,
      resolutionMode: '8k',
      upscaleTarget: 'panel',
      storyboardEnhance: true,
      progressiveUpscale: true,
      sharpnessBoost: true,
      sharpnessLevel: 'studio8k',
      clarityBoost: true,
      contrast: 105,
      quality: 100,
      outputFormat: 'png',
    });
    const batchSummary =
      totalCount && totalCount > 1
        ? `Batch of ${totalCount} images loaded!`
        : `${loaded.name} (${loaded.width} × ${loaded.height} px)`;
    addToast(
      '8K Crystal Clear Master Active',
      `${batchSummary} — Slices will be enhanced up to 8K Ultra-HD (7680px) cleanly in your browser.`,
      'success'
    );
  });

  useEffect(() => {
    if (error) {
      addToast('Upload Failed', error, 'error');
    }
  }, [error, addToast]);

  const handleExportSuccess = useCallback(
    (info: Omit<RecentExport, 'id' | 'timestamp'>) => {
      addRecentExport(info);
    },
    [addRecentExport]
  );

  // Global Clipboard paste handler
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
        const imageFiles = Array.from(e.clipboardData.files).filter((f) =>
          f.type.startsWith('image/')
        );
        if (imageFiles.length > 0) {
          e.preventDefault();
          loadImagesFromFiles(imageFiles);
          if (currentView !== 'slicer') {
            navigateToView('slicer');
          }
          addToast('Pasted Image(s)', `${imageFiles.length} image(s) loaded`, 'info');
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [loadImagesFromFiles, addToast]);

  const hiddenFileInputRef = useRef<HTMLInputElement>(null);

  const handleTriggerUpload = () => {
    hiddenFileInputRef.current?.click();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      loadImagesFromFiles(Array.from(e.target.files));
      e.target.value = '';
    }
  };

  const [isExporting, setIsExporting] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleBatchExportZip = useCallback(async () => {
    const listToProcess = images && images.length > 0 ? images : image ? [image] : [];
    if (listToProcess.length === 0) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsExporting(true);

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

      setProgress({
        active: true,
        current: totalImages,
        total: totalImages,
        percentage: 95,
        stage: `Packaging all slices from ${totalImages} images into a single ZIP archive...`,
        cancellable: false,
      });

      const zipBase = settings.namingPrefix?.trim() || 'all_slices_batch_export';
      const zipName = zipBase.endsWith('.zip') ? zipBase : `${zipBase}.zip`;

      const { createAndDownloadBatchZip } = await import('./lib/exportUtils');
      await createAndDownloadBatchZip(batchOutputs, zipName, (percent) => {
        setProgress((prev) => ({
          ...prev,
          percentage: 95 + Math.round(percent * 0.05),
        }));
      });

      setIsExporting(false);
      setProgress((prev) => ({ ...prev, active: false }));
      const totalSlices = batchOutputs.reduce((acc, item) => acc + item.panels.length, 0);
      addToast(
        'Batch Export Complete',
        `Successfully saved ${totalSlices} slices from ${totalImages} images into "${zipName}".`,
        'success'
      );
      handleExportSuccess({
        filename: zipName,
        count: totalSlices,
        resolution: resLabel,
        mode: settings.splitMode,
        slices: batchOutputs
          .flatMap((b) => b.panels)
          .slice(0, 9)
          .map((p) => ({
            index: p.index,
            name: p.filename,
            width: p.outputWidth,
            height: p.outputHeight,
          })),
      });
    } catch (err: any) {
      setIsExporting(false);
      setProgress((prev) => ({ ...prev, active: false }));
      if (err?.message !== 'Batch processing cancelled by user.') {
        addToast('Batch Export Failed', err?.message || 'Could not export batch.', 'error');
      } else {
        addToast('Export Cancelled', 'Batch processing was cancelled.', 'info');
      }
    }
  }, [images, image, settings, setProgress, addToast, handleExportSuccess]);

  return (
    <div className="min-h-screen bg-[#F4F9F6] dark:bg-[#041812] text-[#062C22] dark:text-[#F4F9F6] flex flex-col font-sans transition-colors selection:bg-[#00E676] selection:text-[#041812]">
      <input
        ref={hiddenFileInputRef}
        type="file"
        accept="image/png, image/jpeg, image/webp, image/jpg, image/avif"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />

      <AppHeader
        theme={theme}
        toggleTheme={toggleTheme}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        onOpenRecentExports={() => setIsRecentExportsOpen(true)}
        hasImage={!!image}
        batchCount={images.length}
        onNewImage={handleTriggerUpload}
        onDownloadAllZip={handleBatchExportZip}
        isExporting={isExporting}
        hasPanels={false}
        onGoHome={() => navigateToView('home')}
        currentView={currentView}
        onNavigate={(v) => navigateToView(v)}
        user={
          user
            ? Object.assign(Object.create(Object.getPrototypeOf(user)), user, {
                displayName: userProfile?.displayName || user.displayName,
                photoURL: userProfile?.photoURL || user.photoURL,
              })
            : null
        }
        onOpenAuth={() => setIsAuthOpen(true)}
        onSignOut={logOut}
        onOpenApiKeys={() => setIsApiKeysOpen(true)}
      />

      <main className="flex-1 flex flex-col">
        <Suspense fallback={<ViewLoadingFallback />}>
          {currentView === 'home' && (
            <LandingPage
              onGetStarted={() => navigateToView('slicer')}
              onOpenSlicer={() => navigateToView('slicer')}
              onOpenVideoStudio={() => navigateToView('video')}
              onImageSelected={(file) => {
                navigateToView('slicer');
                loadImageFromFile(file);
              }}
              onImagesSelected={(files) => {
                navigateToView('slicer');
                loadImagesFromFiles(files);
              }}
              onSampleSelected={(url, name) => {
                navigateToView('slicer');
                loadImageFromUrl(url, name || 'sample_image.jpg');
                if (name?.includes('3x4')) {
                  updateSettings({ splitMode: 'grid', rows: 4, columns: 3 });
                }
              }}
              onNavigate={(v) => navigateToView(v)}
            />
          )}

          {currentView === 'video' && (
            <MotionVideoStudio
              onBackToDashboard={() => navigateToView('home')}
              onNavigate={(v) => navigateToView(v)}
              existingPanels={motionHandoffPanels}
              handoffNonce={motionHandoffNonce}
              initialVideoUrl={null}
              onToast={addToast}
              onExportSuccess={handleExportSuccess}
              userId={user?.uid}
            />
          )}

          {currentView === 'misscall' && <MissCallHub />}

          {currentView === 'slicer' &&
            (!image ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-xl mx-auto space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-[#062C22] text-[#00E676] flex items-center justify-center mx-auto shadow-md">
                  <Scissors className="w-7 h-7" />
                </div>
                <div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-[#062C22] dark:text-[#F4F9F6] tracking-tight">
                    Drop or Upload an AI Grid to Slice
                  </h2>
                  <p className="text-xs sm:text-sm text-[#4A6B5E] dark:text-[#8FB0A3] mt-1">
                    Choose any Midjourney, ChatGPT, Flux, or Ideogram grid—or press Ctrl/Cmd + V to paste.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTriggerUpload}
                    className="px-5 py-2.5 text-xs font-bold rounded-full text-[#F4F9F6] bg-[#062C22] hover:bg-[#10B981] hover:text-[#041812] dark:bg-[#00E676] dark:text-[#041812] shadow-md transition-all cursor-pointer flex items-center gap-2"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>Choose Image File</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToView('home')}
                    className="px-4 py-2.5 text-xs font-semibold rounded-full text-[#062C22] dark:text-[#F4F9F6] bg-white dark:bg-[#07221B] border border-[#D9EAE2] dark:border-[#10B981]/25 hover:border-[#10B981] transition-colors cursor-pointer"
                  >
                    Back to Home
                  </button>
                </div>
              </div>
            ) : (
              <EditorWorkspace
                image={image}
                images={images}
                activeImageIndex={activeImageIndex}
                onSelectImageIndex={setActiveImageIndex}
                onAddImages={loadImagesFromFiles}
                onRemoveImageIndex={removeImageAtIndex}
                settings={settings}
                canUndo={canUndo}
                canRedo={canRedo}
                onUpdateSettings={updateSettings}
                onUndo={undo}
                onRedo={redo}
                onReset={() => {
                  resetSettings();
                  addToast('Reset', 'Settings restored to defaults.', 'info');
                }}
                onReplaceImage={handleTriggerUpload}
                onRemoveImage={clearImage}
                onToast={addToast}
                onExportSuccess={handleExportSuccess}
                progress={progress}
                setProgress={setProgress}
                onBatchExportZip={handleBatchExportZip}
                onOpenMotionStudio={handleOpenMotionStudioWithPanels}
                onGoHome={() => navigateToView('home')}
              />
            ))}
        </Suspense>
      </main>

      <Suspense fallback={null}>
        <ProcessingModal
          progress={progress}
          onCancel={() => {
            abortControllerRef.current?.abort();
            setProgress((prev) => ({ ...prev, active: false }));
          }}
        />

        <LargeImageModal
          isOpen={isLargeImageWarning}
          dimensions={pendingDimensions}
          onAcceptFull={acceptLargeImage}
          onResizeSafe={() => resizeAndAcceptLargeImage(4096)}
          onCancel={() => {
            clearImage();
            setError(null);
          }}
        />

        <KeyboardShortcutsModal
          isOpen={isShortcutsOpen}
          onClose={() => setIsShortcutsOpen(false)}
        />

        <AuthModal
          isOpen={isAuthOpen}
          onClose={() => setIsAuthOpen(false)}
          onSignInGoogle={signInWithGoogle}
          onSignInEmail={signInWithEmail}
          onSignUpEmail={signUpWithEmail}
          onResetPassword={authResetPassword}
          onToast={addToast}
        />

        <RecentExportsDrawer
          isOpen={isRecentExportsOpen}
          onClose={() => setIsRecentExportsOpen(false)}
          recentExports={recentExports}
          onClear={clearRecentExports}
        />

        <ApiKeysModal
          isOpen={isApiKeysOpen}
          onClose={() => setIsApiKeysOpen(false)}
          userId={user?.uid}
          onOpenAuth={() => setIsAuthOpen(true)}
          onToast={addToast}
        />

        <ToastContainer toasts={toasts} onRemove={removeToast} />
        <PwaUpdateToast />
      </Suspense>
    </div>
  );
}
