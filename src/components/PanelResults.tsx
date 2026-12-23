import React, { useState } from 'react';
import {
  Download,
  FileArchive,
  FileText,
  GripVertical,
  Edit2,
  Check,
  X,
  Layers,
  Sparkles,
  ExternalLink,
  RefreshCw,
  Eye,
  Maximize2,
  Zap,
  Film,
} from 'lucide-react';
import { PanelSlice, LoadedImage } from '../types';
import { formatBytes } from '../lib/imageEngine';
import { PanelInspectorModal } from './PanelInspectorModal';

interface PanelResultsProps {
  panels: PanelSlice[];
  sourceImage?: LoadedImage;
  selectedPanelId: string | null;
  isGenerating: boolean;
  batchCount?: number;
  onBatchDownloadZip?: () => void;
  onSelectPanel: (id: string) => void;
  onDownloadSingle: (panel: PanelSlice) => void;
  onDownloadAll: () => void;
  onDownloadZip: () => void;
  onDownloadPdf: () => void;
  onOpenVideo?: () => void;
  onReorderPanels: (reordered: PanelSlice[]) => void;
  onRenamePanel: (id: string, newName: string) => void;
  onGenerate: () => void;
  onCloseMobile?: () => void;
  excludedPanelIds?: Set<string>;
  onToggleExcludePanel?: (id: string) => void;
  canvasTheme?: 'dark' | 'light';
}

export const PanelResults: React.FC<PanelResultsProps> = ({
  panels,
  sourceImage,
  selectedPanelId,
  isGenerating,
  batchCount,
  onBatchDownloadZip,
  onSelectPanel,
  onDownloadSingle,
  onDownloadAll,
  onDownloadZip,
  onDownloadPdf,
  onOpenVideo,
  onReorderPanels,
  onRenamePanel,
  onGenerate,
  onCloseMobile,
  excludedPanelIds,
  onToggleExcludePanel,
  canvasTheme = 'dark',
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>('');
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [inspectingPanel, setInspectingPanel] = useState<PanelSlice | null>(null);

  const selectedPanel = panels.find((p) => p.id === selectedPanelId) || panels[0];

  const totalBytes = panels.reduce((acc, p) => acc + (p.sizeBytes || 0), 0);

  // Drag & drop handlers for reordering
  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const reordered = [...panels];
    const item = reordered.splice(draggedIndex, 1)[0];
    reordered.splice(index, 0, item);

    // Update index sequence
    const updated = reordered.map((p, idx) => ({
      ...p,
      index: idx + 1,
    }));

    setDraggedIndex(index);
    onReorderPanels(updated);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  const startEditing = (panel: PanelSlice) => {
    setEditingId(panel.id);
    setEditingName(panel.customName || panel.filename);
  };

  const saveEditing = (id: string) => {
    if (editingName.trim()) {
      onRenamePanel(id, editingName.trim());
    }
    setEditingId(null);
  };

  const is8K = panels.some(
    (p) => (p.outputWidth && p.outputWidth >= 4000) || (p.outputHeight && p.outputHeight >= 4000)
  );
  const is4K =
    !is8K &&
    panels.some(
      (p) => (p.outputWidth && p.outputWidth >= 2600) || (p.outputHeight && p.outputHeight >= 2600)
    );

  const isDarkPanel = canvasTheme === 'dark';

  return (
    <div
      className={`w-full h-full flex flex-col justify-between overflow-y-auto transition-colors border-l ${
        isDarkPanel
          ? 'bg-[#07221B] border-[#10B981]/20 text-[#F4F9F6]'
          : 'bg-white border-[#D9EAE2] text-[#062C22]'
      }`}
    >
      {/* Top Header */}
      <div
        className={`p-4 border-b backdrop-blur-md sticky top-0 z-10 ${
          isDarkPanel
            ? 'bg-[#07221B]/95 border-[#10B981]/20'
            : 'bg-white/95 border-[#D9EAE2]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-xs tracking-wider uppercase font-mono">
              PANEL EXPORTS
            </h3>
            {panels.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#00E676]/15 text-[#10B981] border border-[#10B981]/30">
                {is8K ? '8K' : is4K ? '4K' : 'HD'} · {panels.filter((p) => !excludedPanelIds?.has(p.id)).length}/{panels.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {panels.length > 0 && (
              <span className={`text-[11px] font-mono ${isDarkPanel ? 'text-[#8FB0A3]' : 'text-[#4A6B5E]'}`}>
                {formatBytes(totalBytes)}
              </span>
            )}
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#041812] text-[#F4F9F6] font-medium text-xs border border-[#10B981]/25 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Canvas</span>
              </button>
            )}
          </div>
        </div>

        {/* Global Export Actions */}
        {panels.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5 mt-2.5">
            <button
              type="button"
              onClick={onDownloadZip}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-bold bg-[#00E676] hover:bg-[#10B981] text-[#041812] shadow-xs transition-all active:scale-[0.98] cursor-pointer"
              title="Download ZIP archive of selected panels"
            >
              <FileArchive className="w-3.5 h-3.5" />
              <span>Export .ZIP</span>
            </button>

            <button
              type="button"
              onClick={onDownloadPdf}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-bold border transition-colors active:scale-[0.98] cursor-pointer ${
                isDarkPanel
                  ? 'bg-[#041812] hover:bg-[#10B981]/15 text-[#F4F9F6] border-[#10B981]/30'
                  : 'bg-[#F4F9F6] hover:bg-[#10B981]/15 text-[#062C22] border-[#D9EAE2]'
              }`}
              title="Download LinkedIn PDF Carousel"
            >
              <FileText className="w-3.5 h-3.5 text-[#10B981]" />
              <span>LinkedIn PDF</span>
            </button>

            <button
              type="button"
              onClick={onDownloadAll}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                isDarkPanel
                  ? 'bg-[#041812]/60 hover:bg-[#041812] text-[#8FB0A3] hover:text-white border-[#10B981]/20'
                  : 'bg-white hover:bg-[#F4F9F6] text-[#4A6B5E] border-[#D9EAE2]'
              }`}
              title="Download all panels as separate PNGs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>All PNGs</span>
            </button>

            {onOpenVideo && (
              <button
                type="button"
                onClick={onOpenVideo}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                  isDarkPanel
                    ? 'bg-[#041812]/60 hover:bg-[#041812] text-[#00E676] border-[#10B981]/25'
                    : 'bg-white hover:bg-[#F4F9F6] text-[#062C22] border-[#D9EAE2]'
                }`}
                title="Animate sliced panels directly in Motion Video Studio"
              >
                <Film className="w-3.5 h-3.5 text-[#10B981]" />
                <span>Motion Reel</span>
              </button>
            )}
          </div>
        ) : (
          <p className={`text-xs ${isDarkPanel ? 'text-[#8FB0A3]' : 'text-[#4A6B5E]'}`}>
            Live slide previews — tap any slide to download or skip.
          </p>
        )}

        {/* Batch Export Card for Multi-image */}
        {batchCount && batchCount > 1 && onBatchDownloadZip && (
          <div className="mt-3 p-2.5 rounded-xl bg-[#10B981]/10 border border-[#10B981]/30 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold flex items-center gap-1.5 text-[#10B981]">
                <Sparkles className="w-3.5 h-3.5" />
                Batch Mode ({batchCount} Images)
              </span>
              <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-[#00E676]/20 text-[#00E676]">
                Single ZIP
              </span>
            </div>
            <button
              type="button"
              onClick={onBatchDownloadZip}
              disabled={isGenerating}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-bold bg-[#00E676] hover:bg-[#10B981] text-[#041812] shadow-sm transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            >
              <FileArchive className="w-3.5 h-3.5" />
              <span>Export All {batchCount} Images to ZIP</span>
            </button>
          </div>
        )}
      </div>

      {/* Main List Area */}
      <div className="p-3.5 flex-1 space-y-2.5">
        {panels.length === 0 ? (
          <div className="py-10 px-4 rounded-xl border border-dashed border-[#10B981]/30 text-center flex flex-col items-center justify-center">
            <div className="w-9 h-9 rounded-lg bg-[#10B981]/15 text-[#00E676] flex items-center justify-center mb-2.5">
              <RefreshCw className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
            </div>
            <h4 className="text-xs font-semibold mb-1">
              {isGenerating ? 'Preparing slides...' : 'Creating live previews...'}
            </h4>
            <button
              type="button"
              onClick={onGenerate}
              disabled={isGenerating}
              className="mt-2 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#00E676] hover:bg-[#10B981] text-[#041812] transition-colors cursor-pointer"
            >
              {isGenerating ? 'Slicing...' : 'Slice Now'}
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 pb-1 font-mono">
              <span>DRAG TO REORDER</span>
              <span>{panels.length} SLICES</span>
            </div>

            <div className="space-y-2">
              {panels.map((panel, idx) => {
                const isSelected = selectedPanelId === panel.id;
                const isEditing = editingId === panel.id;
                const isExcluded = excludedPanelIds?.has(panel.id) ?? false;

                return (
                  <div
                    key={panel.id}
                    draggable
                    onDragStart={() => handleDragStart(idx)}
                    onDragOver={(e) => handleDragOver(e, idx)}
                    onDragEnd={handleDragEnd}
                    onClick={() => onSelectPanel(panel.id)}
                    className={`group relative p-2.5 rounded-xl border transition-all cursor-pointer ${
                      isExcluded ? 'opacity-45' : ''
                    } ${
                      isSelected
                        ? isDarkPanel
                          ? 'bg-[#00E676]/10 border-[#00E676] shadow-[0_0_12px_rgba(0,230,118,0.18)]'
                          : 'bg-[#10B981]/10 border-[#10B981]'
                        : isDarkPanel
                        ? 'bg-[#041812]/80 border-[#10B981]/18 hover:border-[#10B981]/50'
                        : 'bg-[#F4F9F6] border-[#D9EAE2] hover:border-[#10B981]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      {onToggleExcludePanel && (
                        <input
                          type="checkbox"
                          checked={!isExcluded}
                          onChange={(e) => {
                            e.stopPropagation();
                            onToggleExcludePanel(panel.id);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          title={isExcluded ? 'Include panel in export' : 'Exclude panel from export'}
                          className="rounded accent-[#00E676] cursor-pointer shrink-0"
                        />
                      )}
                      {/* Drag Handle */}
                      <div
                        className="text-[#8FB0A3] hover:text-white cursor-grab active:cursor-grabbing p-0.5"
                        title="Drag to reorder"
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </div>

                      {/* Thumbnail Preview with 8K Inspector Trigger */}
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          setInspectingPanel(panel);
                        }}
                        className="relative w-12 h-12 rounded bg-gray-200 dark:bg-[#050505] border border-gray-300 dark:border-[#1F2937] overflow-hidden shrink-0 flex items-center justify-center group/thumb cursor-zoom-in"
                        title="Click to inspect 8K crystal-clear sharpness in 1:1 zoom"
                      >
                        {panel.blobUrl ? (
                          <>
                            <img
                              src={panel.blobUrl}
                              alt={panel.filename}
                              className="w-full h-full object-cover transition-transform group-hover/thumb:scale-110"
                            />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-opacity text-white">
                              <Eye className="w-4 h-4" />
                            </div>
                          </>
                        ) : (
                          <span className="text-[9px] font-mono text-gray-500">#{panel.index}</span>
                        )}
                      </div>

                      {/* Details & Filename */}
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              className="w-full px-2 py-0.5 text-xs font-mono rounded bg-[#041812] border border-[#00E676] text-white"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => saveEditing(panel.id)}
                              className="p-1 rounded bg-[#00E676] text-[#041812] hover:bg-[#10B981]"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="p-1 rounded bg-gray-200 dark:bg-[#1F2937] text-gray-700 dark:text-gray-300"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-[#00E676] font-mono">
                              #{String(panel.index).padStart(2, '0')}
                            </span>
                            <span
                              className="text-xs font-medium truncate"
                              title={panel.customName || panel.filename}
                            >
                              {panel.customName || panel.filename}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                startEditing(panel);
                              }}
                              className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 p-0.5 transition-opacity"
                              title="Rename panel"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-2 text-[11px] font-mono text-gray-500 dark:text-gray-400 mt-1 flex-wrap">
                          <span className="font-semibold text-gray-800 dark:text-gray-200">
                            {panel.outputWidth} × {panel.outputHeight} px
                          </span>
                          {panel.outputWidth >= 5000 || panel.outputHeight >= 4000 ? (
                            <span className="text-[9px] px-1 py-0.5 rounded bg-[#FFD400]/15 text-[#FFD400] font-bold border border-[#FFD400]/30">
                              8K
                            </span>
                          ) : panel.outputWidth >= 2600 || panel.outputHeight >= 2000 ? (
                            <span className="text-[9px] px-1 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] font-bold border border-[#10B981]/30">
                              4K
                            </span>
                          ) : null}
                          <span>•</span>
                          <span className="uppercase">{panel.format}</span>
                          {panel.sizeBytes && (
                            <>
                              <span>•</span>
                              <span>{formatBytes(panel.sizeBytes)}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Action Buttons: Inspect 8K & Download */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectingPanel(panel);
                          }}
                          className="p-1.5 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/30 text-[#00E676] transition-colors border border-[#10B981]/30 cursor-pointer"
                          title="Inspect 8K quality"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDownloadSingle(panel);
                          }}
                          className={`p-1.5 rounded-lg transition-colors border cursor-pointer ${
                            isDarkPanel
                              ? 'bg-[#041812] hover:bg-[#10B981]/20 text-[#F4F9F6] border-[#10B981]/25'
                              : 'bg-white hover:bg-[#F4F9F6] text-[#062C22] border-[#D9EAE2]'
                          }`}
                          title="Download this panel"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Selected Panel Inspector Footer */}
      {selectedPanel && (
        <div
          className={`p-4 border-t ${
            isDarkPanel
              ? 'bg-[#041812] border-[#10B981]/20'
              : 'bg-[#F4F9F6] border-[#D9EAE2]'
          }`}
        >
          <div className="text-xs font-mono font-medium mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <span className="text-[#00E676] font-bold">#{String(selectedPanel.index).padStart(2, '0')}</span>
              <span className="uppercase tracking-wider text-[11px]">INSPECTOR</span>
            </span>
            <span className={`text-[10px] font-mono ${isDarkPanel ? 'text-[#8FB0A3]' : 'text-[#4A6B5E]'}`}>
              ({selectedPanel.sourceX}, {selectedPanel.sourceY})
            </span>
          </div>

          <div
            className={`grid grid-cols-2 gap-2 text-[11px] font-mono p-2.5 rounded-lg border mb-3 ${
              isDarkPanel
                ? 'bg-[#07221B] border-[#10B981]/20'
                : 'bg-white border-[#D9EAE2]'
            }`}
          >
            <div>
              <span className={`block text-[10px] ${isDarkPanel ? 'text-[#8FB0A3]' : 'text-[#4A6B5E]'}`}>
                SOURCE CROP
              </span>
              <span className="font-medium">
                {selectedPanel.sourceWidth} × {selectedPanel.sourceHeight}px
              </span>
            </div>
            <div>
              <span className={`block text-[10px] ${isDarkPanel ? 'text-[#8FB0A3]' : 'text-[#4A6B5E]'}`}>
                EXPORT SIZE
              </span>
              <span className="text-[#00E676] font-bold">
                {selectedPanel.outputWidth} × {selectedPanel.outputHeight}px
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setInspectingPanel(selectedPanel)}
              className="py-2 px-2.5 rounded-lg text-xs font-bold bg-[#00E676] hover:bg-[#10B981] text-[#041812] shadow-xs transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Inspect 8K</span>
            </button>

            <button
              type="button"
              onClick={() => onDownloadSingle(selectedPanel)}
              className={`py-2 px-2.5 rounded-lg text-xs font-semibold border transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                isDarkPanel
                  ? 'bg-[#07221B] hover:bg-[#10B981]/15 text-[#F4F9F6] border-[#10B981]/30'
                  : 'bg-white hover:bg-[#F4F9F6] text-[#062C22] border-[#D9EAE2]'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
        </div>
      )}

      {/* 8K Crystal Clear Zoom & Quality Inspector Modal */}
      {inspectingPanel && sourceImage && (
        <PanelInspectorModal
          panel={inspectingPanel}
          sourceImage={sourceImage}
          isOpen={Boolean(inspectingPanel)}
          onClose={() => setInspectingPanel(null)}
          onDownload={onDownloadSingle}
        />
      )}
    </div>
  );
};
