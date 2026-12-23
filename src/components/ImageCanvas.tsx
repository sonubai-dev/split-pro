import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCcw,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Move,
  Grid as GridIcon,
  Layers,
  Shield,
  Smartphone,
} from 'lucide-react';
import { EditorSettings, LoadedImage, PanelSlice } from '../types';

interface ImageCanvasProps {
  image: LoadedImage;
  settings: EditorSettings;
  slices: Omit<PanelSlice, 'blob' | 'blobUrl' | 'sizeBytes'>[];
  selectedPanelId: string | null;
  onSelectPanel: (id: string) => void;
  onUpdateSettings: (updater: Partial<EditorSettings> | ((prev: EditorSettings) => EditorSettings)) => void;
  onOpenSettings?: () => void;
  onGenerate?: () => void;
  canvasTheme?: 'dark' | 'light';
  onOpenSwipePreview?: () => void;
}

export const ImageCanvas: React.FC<ImageCanvasProps> = ({
  image,
  settings,
  slices,
  selectedPanelId,
  onSelectPanel,
  onUpdateSettings,
  canvasTheme = 'dark',
  onOpenSwipePreview,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [startPan, setStartPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showNumbers, setShowNumbers] = useState(true);
  const [showLines, setShowLines] = useState(true);
  const [showSafeZone, setShowSafeZone] = useState(false);

  // Custom split dragging state
  const [draggingLine, setDraggingLine] = useState<{
    orientation: 'vertical' | 'horizontal';
    index: number;
    initialPos: number;
  } | null>(null);

  const [hoveredLine, setHoveredLine] = useState<{
    orientation: 'vertical' | 'horizontal';
    index: number;
  } | null>(null);

  // Buffered line drag position to prevent thrashing root state on every RAF frame
  const [dragOverride, setDragOverride] = useState<{
    orientation: 'vertical' | 'horizontal';
    index: number;
    pos: number;
  } | null>(null);
  const dragOverrideRef = useRef<typeof dragOverride>(null);
  dragOverrideRef.current = dragOverride;

  // RAF ref for high performance throttling
  const rafRef = useRef<number | null>(null);

  // Derive grid lines for non-custom modes to draw a strong overlay
  const derivedVLines = React.useMemo(() => {
    if (settings.splitMode === 'custom') return [];
    const lines = new Set<number>();
    slices.forEach(slice => {
      if (slice.sourceX > 0) lines.add(slice.sourceX);
      if (slice.sourceX + slice.sourceWidth < image.width) lines.add(slice.sourceX + slice.sourceWidth);
    });
    return Array.from(lines);
  }, [slices, settings.splitMode, image.width]);

  const derivedHLines = React.useMemo(() => {
    if (settings.splitMode === 'custom') return [];
    const lines = new Set<number>();
    slices.forEach(slice => {
      if (slice.sourceY > 0) lines.add(slice.sourceY);
      if (slice.sourceY + slice.sourceHeight < image.height) lines.add(slice.sourceY + slice.sourceHeight);
    });
    return Array.from(lines);
  }, [slices, settings.splitMode, image.height]);

  // Track whether user has manually zoomed/panned so ResizeObserver only auto-fits cleanly
  const hasUserZoomedRef = useRef(false);

  // Initial fit to screen on image load (with responsive padding for mobile)
  const fitToScreen = useCallback(() => {
    if (!containerRef.current || !image) return;
    const isMobile = containerRef.current.clientWidth < 640;
    const padX = isMobile ? 20 : 48;
    const padY = isMobile ? 76 : 92; // leave breathing room for floating toolbar
    const containerW = containerRef.current.clientWidth - padX;
    const containerH = containerRef.current.clientHeight - padY;
    if (containerW <= 0 || containerH <= 0) return;

    const scaleW = containerW / Math.max(1, image.width);
    const scaleH = containerH / Math.max(1, image.height);
    const fitScale = Math.min(scaleW, scaleH, 1.0); // Don't upscale past 100% on initial fit

    hasUserZoomedRef.current = false;
    setZoom(fitScale > 0 ? fitScale : 0.5);
    setPan({ x: 0, y: 0 });
  }, [image]);

  useEffect(() => {
    fitToScreen();
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!hasUserZoomedRef.current) {
        fitToScreen();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitToScreen]);

  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  // Handle Zoom In / Out
  const handleZoomIn = () => setZoom((z) => Math.min(5.0, Math.round((z + 0.15) * 100) / 100));
  const handleZoomOut = () => setZoom((z) => Math.max(0.1, Math.round((z - 0.15) * 100) / 100));
  const handleResetZoom = () => {
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
  };

  // Wheel zoom
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const zoomDelta = e.deltaY < 0 ? 0.1 : -0.1;
    setZoom((z) => {
      const next = Math.max(0.1, Math.min(5.0, z + zoomDelta));
      return Math.round(next * 100) / 100;
    });
  };

  // Canvas Pan Handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (draggingLine) return;
    if (e.button === 0 || e.button === 1) {
      // Left click on background or middle click to pan
      setIsPanning(true);
      setStartPan({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  };

  // Touch handlers for mobile pan & pinch-to-zoom
  const touchStartDistRef = useRef<number | null>(null);
  const touchStartZoomRef = useRef<number>(1);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (draggingLine) return;
    if (e.touches.length === 1) {
      setIsPanning(true);
      setStartPan({
        x: e.touches[0].clientX - pan.x,
        y: e.touches[0].clientY - pan.y,
      });
      touchStartDistRef.current = null;
    } else if (e.touches.length === 2) {
      setIsPanning(false);
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      touchStartDistRef.current = dist;
      touchStartZoomRef.current = zoom;
    }
  };

  const processMove = (clientX: number, clientY: number) => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
    }

    rafRef.current = requestAnimationFrame(() => {
      if (isPanning) {
        setPan({
          x: clientX - startPan.x,
          y: clientY - startPan.y,
        });
        return;
      }

      if (draggingLine && containerRef.current) {
        const imageContainer = document.getElementById('canvas-image-layer');
        if (!imageContainer) return;
        const rect = imageContainer.getBoundingClientRect();

        if (draggingLine.orientation === 'vertical') {
          const mouseX = clientX - rect.left;
          const safeZoom = Math.max(0.01, zoom);
          let sourceX = Math.round(mouseX / safeZoom);
          const minBound = Math.min(1, Math.floor(image.width * 0.05));
          const maxBound = Math.max(minBound + 1, image.width - 1);
          sourceX = Math.max(minBound, Math.min(maxBound, sourceX));

          // Snap to center, quarters, thirds (within 15px)
          const snapPoints = [
            Math.round(image.width * 0.5),
            Math.round(image.width * 0.25),
            Math.round(image.width * 0.75),
            Math.round(image.width * 0.3333),
            Math.round(image.width * 0.6667),
          ];

          for (const sp of snapPoints) {
            if (Math.abs(sourceX - sp) < 15) {
              sourceX = sp;
              break;
            }
          }

          setDragOverride({
            orientation: 'vertical',
            index: draggingLine.index,
            pos: sourceX,
          });
        } else {
          const mouseY = clientY - rect.top;
          const safeZoom = Math.max(0.01, zoom);
          let sourceY = Math.round(mouseY / safeZoom);
          const minBound = Math.min(1, Math.floor(image.height * 0.05));
          const maxBound = Math.max(minBound + 1, image.height - 1);
          sourceY = Math.max(minBound, Math.min(maxBound, sourceY));

          // Snap to center, quarters, thirds
          const snapPoints = [
            Math.round(image.height * 0.5),
            Math.round(image.height * 0.25),
            Math.round(image.height * 0.75),
            Math.round(image.height * 0.3333),
            Math.round(image.height * 0.6667),
          ];

          for (const sp of snapPoints) {
            if (Math.abs(sourceY - sp) < 15) {
              sourceY = sp;
              break;
            }
          }

          setDragOverride({
            orientation: 'horizontal',
            index: draggingLine.index,
            pos: sourceY,
          });
        }
      }
    });
  };

  const commitDragOverride = () => {
    if (dragOverrideRef.current) {
      const { orientation, index, pos } = dragOverrideRef.current;
      onUpdateSettings((prev) => {
        if (orientation === 'vertical') {
          const next = [...prev.customVLines];
          next[index] = pos;
          return { ...prev, customVLines: next.sort((a, b) => a - b) };
        } else {
          const next = [...prev.customHLines];
          next[index] = pos;
          return { ...prev, customHLines: next.sort((a, b) => a - b) };
        }
      });
      setDragOverride(null);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && (isPanning || draggingLine)) {
      processMove(e.touches[0].clientX, e.touches[0].clientY);
    } else if (e.touches.length === 2 && touchStartDistRef.current) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const scale = dist / touchStartDistRef.current;
      const nextZoom = Math.max(0.1, Math.min(5.0, touchStartZoomRef.current * scale));
      setZoom(Math.round(nextZoom * 100) / 100);
    }
  };

  const handleTouchEnd = () => {
    commitDragOverride();
    setIsPanning(false);
    setDraggingLine(null);
    touchStartDistRef.current = null;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isPanning && !draggingLine) return;
    processMove(e.clientX, e.clientY);
  };

  const handleMouseUp = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
    }
    commitDragOverride();
    setIsPanning(false);
    setDraggingLine(null);
  };

  // Add custom split line by clicking
  const handleAddVerticalLine = (posX?: number) => {
    const pos = posX ?? Math.round(image.width / 2);
    onUpdateSettings((prev) => ({
      ...prev,
      splitMode: 'custom',
      customVLines: [...prev.customVLines, pos].sort((a, b) => a - b),
    }));
  };

  const handleAddHorizontalLine = (posY?: number) => {
    const pos = posY ?? Math.round(image.height / 2);
    onUpdateSettings((prev) => ({
      ...prev,
      splitMode: 'custom',
      customHLines: [...prev.customHLines, pos].sort((a, b) => a - b),
    }));
  };

  const handleDeleteCustomLine = (orientation: 'vertical' | 'horizontal', index: number) => {
    onUpdateSettings((prev) => {
      if (orientation === 'vertical') {
        const next = [...prev.customVLines];
        next.splice(index, 1);
        return { ...prev, customVLines: next };
      } else {
        const next = [...prev.customHLines];
        next.splice(index, 1);
        return { ...prev, customHLines: next };
      }
    });
  };

  // Double click canvas to add split line in custom mode
  const handleCanvasDoubleClick = (e: React.MouseEvent) => {
    if (settings.splitMode !== 'custom') return;
    const imageContainer = document.getElementById('canvas-image-layer');
    if (!imageContainer) return;
    const rect = imageContainer.getBoundingClientRect();
    const sourceX = Math.round((e.clientX - rect.left) / zoom);
    const sourceY = Math.round((e.clientY - rect.top) / zoom);

    if (sourceX > 0 && sourceX < image.width && sourceY > 0 && sourceY < image.height) {
      // Add vertical line at this X
      handleAddVerticalLine(sourceX);
    }
  };

  return (
    <div
      ref={containerRef}
      id="main-image-canvas-viewport"
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onDoubleClick={handleCanvasDoubleClick}
      className={`relative w-full h-full min-h-0 flex-1 flex items-center justify-center overflow-hidden select-none touch-none transition-colors ${
        canvasTheme === 'dark' ? 'bg-studio-canvas-dark' : 'bg-studio-canvas-light'
      } ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {/* Floating Bottom-Center Glass Toolbar */}
      <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-0.5 sm:gap-1 px-2 py-1 rounded-full bg-[#07221B]/90 text-[#F4F9F6] border border-[#10B981]/25 backdrop-blur-xl shadow-2xl max-w-[calc(100%-1.5rem)] overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={handleZoomOut}
          className="p-1.5 rounded-full hover:bg-white/10 text-[#8FB0A3] hover:text-white transition-colors cursor-pointer"
          title="Zoom Out (-)"
          aria-label="Zoom Out"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={fitToScreen}
          className="p-1.5 rounded-full hover:bg-white/10 text-[#8FB0A3] hover:text-[#00E676] transition-colors cursor-pointer"
          title="Fit to Screen (0)"
          aria-label="Fit to Screen"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={handleResetZoom}
          className="px-2 py-1 text-[11px] font-mono font-semibold hover:bg-white/10 rounded-full text-[#F4F9F6] transition-colors cursor-pointer whitespace-nowrap"
          title="Reset to 100%"
        >
          {Math.round(zoom * 100)}%
        </button>

        <button
          type="button"
          onClick={handleZoomIn}
          className="p-1.5 rounded-full hover:bg-white/10 text-[#8FB0A3] hover:text-white transition-colors cursor-pointer"
          title="Zoom In (+)"
          aria-label="Zoom In"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[#10B981]/20 mx-0.5 shrink-0" />

        <button
          type="button"
          onClick={() => setShowLines((v) => !v)}
          className={`p-1.5 rounded-full transition-colors cursor-pointer ${
            showLines
              ? 'bg-[#00E676]/20 text-[#00E676]'
              : 'hover:bg-white/10 text-[#8FB0A3] hover:text-white'
          }`}
          title="Before / After Grid Toggle"
          aria-label="Toggle Grid Cut-Lines"
        >
          {showLines ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => setShowNumbers((v) => !v)}
          className={`p-1.5 rounded-full transition-colors cursor-pointer ${
            showNumbers
              ? 'bg-[#00E676]/20 text-[#00E676]'
              : 'hover:bg-white/10 text-[#8FB0A3] hover:text-white'
          }`}
          title="Toggle Panel Numbers"
          aria-label="Toggle Panel Numbers"
        >
          <Layers className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setShowSafeZone((v) => !v)}
          className={`hidden sm:inline-flex p-1.5 rounded-full transition-colors cursor-pointer ${
            showSafeZone
              ? 'bg-[#FFD400]/20 text-[#FFD400]'
              : 'hover:bg-white/10 text-[#8FB0A3] hover:text-white'
          }`}
          title="Toggle Social Safe-Zone Guides"
          aria-label="Toggle Social Safe-Zone Guides"
        >
          <Shield className="w-3.5 h-3.5" />
        </button>

        {onOpenSwipePreview && (
          <>
            <div className="w-px h-4 bg-[#10B981]/20 mx-0.5 shrink-0" />
            <button
              type="button"
              onClick={onOpenSwipePreview}
              className="px-2.5 py-1 rounded-full bg-[#00E676] hover:bg-[#10B981] text-[#041812] text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap"
              title="Swipe Carousel Preview"
            >
              <Smartphone className="w-3 h-3" />
              <span className="hidden sm:inline">Swipe Preview</span>
              <span className="sm:hidden">Swipe</span>
            </button>
          </>
        )}
      </div>

      {/* Floating Custom Mode Toolbar (when custom mode is active) */}
      {settings.splitMode === 'custom' && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 p-1.5 rounded-full bg-[#07221B]/95 border border-[#10B981]/30 backdrop-blur-md shadow-xl text-xs">
          <span className="text-[#8FB0A3] px-2 font-mono text-[10px]">CUSTOM:</span>
          <button
            type="button"
            onClick={() => handleAddVerticalLine()}
            className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#041812] hover:bg-[#10B981]/20 text-[#F4F9F6] font-medium transition-colors border border-[#10B981]/25 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#00E676]" />
            <span>Vertical</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddHorizontalLine()}
            className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#041812] hover:bg-[#10B981]/20 text-[#F4F9F6] font-medium transition-colors border border-[#10B981]/25 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#00E676]" />
            <span>Horizontal</span>
          </button>
        </div>
      )}

      {/* Main Canvas Workspace Transformed Layer */}
      <div
        id="canvas-transform-wrapper"
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
          transition: isPanning || draggingLine ? 'none' : 'transform 0.08s cubic-bezier(0.2, 0, 0, 1)',
          willChange: 'transform',
        }}
        className="relative flex items-center justify-center"
      >
        <div
          id="canvas-image-layer"
          style={{
            width: image.width * zoom,
            height: image.height * zoom,
            contain: 'layout paint size',
            touchAction: 'none',
          }}
          className="relative shadow-2xl rounded-sm overflow-hidden select-none border border-[#1F2937]"
        >
          {/* Real Source Image Display */}
          <img
            src={image.url}
            alt={image.name}
            draggable={false}
            className="w-full h-full object-contain pointer-events-none block transition-[filter] duration-150"
            style={{
              imageRendering: zoom > 2 ? 'pixelated' : 'auto',
              filter: (settings.contrast !== undefined && settings.contrast !== 100)
                ? `contrast(${settings.contrast}%)`
                : undefined,
            }}
          />

          {/* Slices & Overlays Layer */}
          {showLines && (
            <div className="absolute inset-0 pointer-events-none">
              {slices.map((slice) => {
                const isSelected = selectedPanelId === slice.id;
                const left = slice.sourceX * zoom;
                const top = slice.sourceY * zoom;
                const width = slice.sourceWidth * zoom;
                const height = slice.sourceHeight * zoom;

                return (
                  <div
                    key={slice.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPanel(slice.id);
                    }}
                    style={{
                      left: `${left}px`,
                      top: `${top}px`,
                      width: `${width}px`,
                      height: `${height}px`,
                    }}
                    className={`absolute pointer-events-auto border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-2 border-[#00E676] bg-[#00E676]/12 ring-2 ring-[#00E676]/40 z-10 shadow-[0_0_16px_rgba(0,230,118,0.3)]'
                        : 'border border-dashed border-[#00E676]/60 hover:border-[#00E676] hover:bg-[#00E676]/8'
                    }`}
                  >
                    {/* Panel Number Badge — Electric Mint index badge */}
                    {showNumbers && width >= 28 && (
                      <div
                        className={`absolute flex items-center gap-1 rounded-full bg-[#041812]/90 text-[#F4F9F6] border border-[#00E676]/40 font-mono font-bold shadow-sm pointer-events-none backdrop-blur-xs max-w-[calc(100%-8px)] overflow-hidden ${
                          width < 92 ? 'top-1 left-1 px-1.5 py-0.5 text-[9px]' : 'top-2 left-2 px-2 py-0.5 text-[10px]'
                        }`}
                      >
                        <span className="text-[#00E676] font-bold shrink-0">
                          {String(slice.index).padStart(2, '0')}
                        </span>
                        {width >= 150 && (
                          <span className="text-[#8FB0A3] text-[9px] truncate">
                            {slice.sourceWidth}×{slice.sourceHeight}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Selected Badge info */}
                    {isSelected && (
                      <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-[#00E676] text-[#041812] font-bold text-[10px] font-mono shadow-md">
                        SELECTED
                      </div>
                    )}

                    {/* Social Safe-Zone inset margin guide */}
                    {showSafeZone && (
                      <div className="absolute inset-x-[6%] top-[10%] bottom-[16%] border border-dashed border-amber-400/80 pointer-events-none rounded-xs" />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Dynamic Electric Mint Glowing Cut-Lines */}
          {showLines && settings.splitMode !== 'custom' && (
            <div className="absolute inset-0 pointer-events-none z-20">
              {derivedVLines.map((vPos, idx) => (
                <div
                  key={`dv_${idx}`}
                  style={{ left: `${vPos * zoom}px` }}
                  className="absolute top-0 bottom-0 w-0 border-l-2 border-dashed border-[#00E676] drop-shadow-[0_0_8px_rgba(0,230,118,0.85)] z-20 transition-all duration-200"
                />
              ))}
              {derivedHLines.map((hPos, idx) => (
                <div
                  key={`dh_${idx}`}
                  style={{ top: `${hPos * zoom}px` }}
                  className="absolute left-0 right-0 h-0 border-t-2 border-dashed border-[#00E676] drop-shadow-[0_0_8px_rgba(0,230,118,0.85)] z-20 transition-all duration-200"
                />
              ))}
            </div>
          )}

          {/* Interactive Custom Split Drag Handles */}
          {settings.splitMode === 'custom' && (
            <div className="absolute inset-0 pointer-events-none">
              {/* Vertical Lines */}
              {settings.customVLines.map((vPos, idx) => {
                const currentV =
                  dragOverride?.orientation === 'vertical' && dragOverride.index === idx
                    ? dragOverride.pos
                    : vPos;
                const screenX = currentV * zoom;
                const isHovered =
                  hoveredLine?.orientation === 'vertical' && hoveredLine.index === idx;
                const isDragging =
                  draggingLine?.orientation === 'vertical' && draggingLine.index === idx;

                return (
                  <div
                    key={`v_${idx}`}
                    style={{ left: `${screenX}px` }}
                    className="absolute top-0 bottom-0 pointer-events-auto group cursor-col-resize z-30 w-12 -ml-6 flex justify-center touch-none"
                    onMouseEnter={() => setHoveredLine({ orientation: 'vertical', index: idx })}
                    onMouseLeave={() => setHoveredLine(null)}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setDraggingLine({
                        orientation: 'vertical',
                        index: idx,
                        initialPos: vPos,
                      });
                    }}
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      setDraggingLine({
                        orientation: 'vertical',
                        index: idx,
                        initialPos: vPos,
                      });
                    }}
                  >
                    {/* Visual Line */}
                    <div
                      className={`w-[2px] h-full transition-colors ${
                        isDragging || isHovered ? 'bg-[#FFD400] shadow-[0_0_10px_rgba(255,212,0,0.9)]' : 'bg-[#00E676] shadow-[0_0_8px_rgba(0,230,118,0.75)]'
                      }`}
                    />

                    {/* Drag Handle & Tooltip */}
                    <div className="absolute top-1/2 -translate-y-1/2 flex flex-col items-center gap-1">
                      <div className="w-8 h-10 rounded-lg bg-[#07221B] border border-[#00E676] flex items-center justify-center shadow-lg text-[#00E676] cursor-col-resize active:scale-95 transition-transform">
                        <Move className="w-4 h-4 rotate-90" />
                      </div>
                      <div className="hidden sm:block px-1.5 py-0.5 rounded bg-[#041812]/95 text-[#00E676] font-mono text-[9px] border border-[#10B981]/30 shadow-md whitespace-nowrap">
                        X: {Math.round(currentV)}px ({Math.round((currentV / image.width) * 100)}%)
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomLine('vertical', idx);
                        }}
                        onTouchEnd={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          handleDeleteCustomLine('vertical', idx);
                        }}
                        className="p-2 sm:p-1 rounded bg-red-600 hover:bg-red-500 text-white shadow-md transition-transform hover:scale-110 active:scale-95"
                        title="Delete this split line"
                      >
                        <Trash2 className="w-4 h-4 sm:w-2.5 sm:h-2.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Horizontal Lines */}
              {settings.customHLines.map((hPos, idx) => {
                const currentH =
                  dragOverride?.orientation === 'horizontal' && dragOverride.index === idx
                    ? dragOverride.pos
                    : hPos;
                const screenY = currentH * zoom;
                const isHovered =
                  hoveredLine?.orientation === 'horizontal' && hoveredLine.index === idx;
                const isDragging =
                  draggingLine?.orientation === 'horizontal' && draggingLine.index === idx;

                return (
                  <div
                    key={`h_${idx}`}
                    style={{ top: `${screenY}px` }}
                    className="absolute left-0 right-0 pointer-events-auto group cursor-row-resize z-30 h-12 -mt-6 flex flex-col justify-center touch-none"
                    onMouseEnter={() => setHoveredLine({ orientation: 'horizontal', index: idx })}
                    onMouseLeave={() => setHoveredLine(null)}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setDraggingLine({
                        orientation: 'horizontal',
                        index: idx,
                        initialPos: hPos,
                      });
                    }}
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      setDraggingLine({
                        orientation: 'horizontal',
                        index: idx,
                        initialPos: hPos,
                      });
                    }}
                  >
                    {/* Visual Line */}
                    <div
                      className={`h-[2px] w-full transition-colors ${
                        isDragging || isHovered ? 'bg-[#FFD400] shadow-[0_0_10px_rgba(255,212,0,0.9)]' : 'bg-[#00E676] shadow-[0_0_8px_rgba(0,230,118,0.75)]'
                      }`}
                    />

                    {/* Drag Handle & Tooltip */}
                    <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                      <div className="w-10 h-8 rounded bg-[#111827] border border-amber-400 flex items-center justify-center shadow-lg text-[#FFD400] cursor-row-resize active:scale-95 transition-transform">
                        <Move className="w-4 h-4" />
                      </div>
                      <div className="hidden sm:block px-1.5 py-0.5 rounded bg-[#111827]/90 text-amber-300 font-mono text-[9px] border border-[#374151] shadow-md whitespace-nowrap">
                        Y: {Math.round(currentH)}px ({Math.round((currentH / image.height) * 100)}%)
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomLine('horizontal', idx);
                        }}
                        onTouchEnd={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          handleDeleteCustomLine('horizontal', idx);
                        }}
                        className="p-2 sm:p-1 rounded bg-red-600 hover:bg-red-500 text-white shadow-md transition-transform hover:scale-110 active:scale-95"
                        title="Delete this split line"
                      >
                        <Trash2 className="w-4 h-4 sm:w-2.5 sm:h-2.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
