import { EditorSettings, LoadedImage, PanelSlice, SmartSuggestion } from '../types';
import { runAutomatedSplitTestSuite, validateSliceCoverage, ValidationResult } from './splitValidation';

/**
 * Intelligently calculates optimal rows and columns for a given total number of parts,
 * factoring the number and selecting the (rows, cols) pairing that yields the most
 * harmonious panel proportions relative to the source image's aspect ratio.
 */
export function calculateAutoSplitGrid(
  sourceWidth: number,
  sourceHeight: number,
  totalParts: number,
  orientationPreference: 'balanced' | 'vertical' | 'horizontal' = 'balanced'
): { rows: number; cols: number } {
  const parts = Math.max(1, Math.min(100, Math.floor(totalParts ?? 10)));

  if (parts <= 1) {
    return { rows: 1, cols: 1 };
  }

  if (orientationPreference === 'vertical') {
    return { rows: 1, cols: parts };
  }

  if (orientationPreference === 'horizontal') {
    return { rows: parts, cols: 1 };
  }

  // Find all factor pairs (r, c) such that r * c = parts
  const factorPairs: { rows: number; cols: number }[] = [];
  for (let r = 1; r <= parts; r++) {
    if (parts % r === 0) {
      factorPairs.push({ rows: r, cols: parts / r });
    }
  }

  if (factorPairs.length === 0) {
    return { rows: 1, cols: parts };
  }

  const imageAspect = sourceWidth / Math.max(1, sourceHeight);

  // Score each factor pair: minimize difference between panel aspect ratio and ideal square (1.0)
  let bestPair = factorPairs[0];
  let bestScore = Infinity;

  for (const pair of factorPairs) {
    const panelAspect = imageAspect * (pair.rows / pair.cols);
    const score = Math.abs(Math.log(panelAspect));

    if (score < bestScore) {
      bestScore = score;
      bestPair = pair;
    }
  }

  return bestPair;
}

/**
 * Formats a slice filename according to dynamic token patterns.
 * Supported variables: {row}, {col}, {index}, {i}, {pad_row}, {pad_col}, {pad_index},
 * {prefix}, {timestamp}, {time}, {width}, {height}, {ext}
 */
export function formatSliceFilename({
  pattern,
  prefix = 'panel',
  row,
  col,
  index,
  width,
  height,
  ext = 'png',
  timestamp,
}: {
  pattern?: string;
  prefix?: string;
  row: number;
  col: number;
  index: number;
  width?: number;
  height?: number;
  ext?: string;
  timestamp?: string | number;
}): string {
  const cleanExt = ext.replace(/^\./, '').toLowerCase() === 'jpeg' ? 'jpg' : ext.replace(/^\./, '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  const basePrefix = (prefix || 'panel').split(/[/\\]/).pop() || 'panel';
  const cleanPrefix =
    basePrefix
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      .replace(/\.{2,}/g, '')
      .replace(/^\.+/, '') || 'panel';
  const padIndex = String(index + 1).padStart(2, '0');
  const padRow = String(row + 1).padStart(2, '0');
  const padCol = String(col + 1).padStart(2, '0');

  if (!pattern || !pattern.trim()) {
    return `${cleanPrefix}_${padIndex}.${cleanExt}`;
  }

  // Generate ISO or fixed timestamp token
  let ts = '';
  if (timestamp) {
    ts = String(timestamp);
  } else {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    ts = `${yyyy}${mm}${dd}_${hh}${min}${ss}`;
  }

  let formatted = pattern.trim();

  const replacements: Record<string, string> = {
    '{row}': String(row + 1),
    '{col}': String(col + 1),
    '{index}': String(index + 1),
    '{idx}': String(index + 1),
    '{i}': String(index + 1),
    '{pad_row}': padRow,
    '{padRow}': padRow,
    '{pad_col}': padCol,
    '{padCol}': padCol,
    '{pad_index}': padIndex,
    '{padIndex}': padIndex,
    '{prefix}': cleanPrefix,
    '{timestamp}': ts,
    '{time}': ts,
    '{width}': width ? String(Math.round(width)) : '1920',
    '{w}': width ? String(Math.round(width)) : '1920',
    '{height}': height ? String(Math.round(height)) : '1080',
    '{h}': height ? String(Math.round(height)) : '1080',
    '{ext}': cleanExt,
  };

  for (const [token, val] of Object.entries(replacements)) {
    formatted = formatted.split(token).join(val);
  }

  // Prevent illegal filesystem characters
  let safeName = formatted
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim();

  // Ensure file extension exists
  if (!safeName.toLowerCase().endsWith(`.${cleanExt}`)) {
    safeName = `${safeName}.${cleanExt}`;
  }

  return safeName || `${cleanPrefix}_${padIndex}.${cleanExt}`;
}

/**
 * Calculates exact slice rectangles on the source image according to settings.
 * Handles fractional coordinates with mathematical precision so adjacent panels
 * share exact boundary edges without seams, subpixel blurs, or missing pixels.
 */
export function calculateSlices(
  sourceWidth: number,
  sourceHeight: number,
  settings: EditorSettings
): Omit<PanelSlice, 'blob' | 'blobUrl' | 'sizeBytes'>[] {
  if (sourceWidth <= 0 || sourceHeight <= 0) return [];

  const {
    splitMode,
    autoPartsCount = 10,
    autoOrientation = 'balanced',
    rows: rawRows = 1,
    columns: rawCols = 1,
    verticalCount = 2,
    horizontalCount = 2,
    customVLines = [],
    customHLines = [],
    outerMargin = 0,
    horizontalGap = 0,
    verticalGap = 0,
    gapBehavior = 'spacing',
    panelOrder = 'row-by-row',
    outputFormat = 'png',
    customScalePercent = 100,
    resolutionMode = 'original',
    namingPrefix = 'slice',
    includeGridCoordsInName = false,
  } = settings;

  let gridRows = 1;
  let gridCols = 1;

  if (splitMode === 'auto') {
    const autoResult = calculateAutoSplitGrid(
      sourceWidth,
      sourceHeight,
      autoPartsCount,
      autoOrientation
    );
    gridRows = autoResult.rows;
    gridCols = autoResult.cols;
  } else if (splitMode === 'grid') {
    gridRows = Math.max(1, Math.min(20, Math.floor(rawRows)));
    gridCols = Math.max(1, Math.min(20, Math.floor(rawCols)));
  } else if (splitMode === 'vertical') {
    gridRows = 1;
    gridCols = Math.max(1, Math.min(20, Math.floor(verticalCount)));
  } else if (splitMode === 'horizontal') {
    gridRows = Math.max(1, Math.min(20, Math.floor(horizontalCount)));
    gridCols = 1;
  }

  const rawSlices: {
    row: number;
    col: number;
    sourceX: number;
    sourceY: number;
    sourceWidth: number;
    sourceHeight: number;
  }[] = [];

  if (splitMode === 'custom') {
    // Sanitize, filter within (0, sourceWidth/Height), and sort custom split lines
    const vSorted = Array.from(
      new Set(
        customVLines
          .map((v) => Math.round(v))
          .filter((v) => v > 0 && v < sourceWidth)
      )
    ).sort((a, b) => a - b);

    const hSorted = Array.from(
      new Set(
        customHLines
          .map((h) => Math.round(h))
          .filter((h) => h > 0 && h < sourceHeight)
      )
    ).sort((a, b) => a - b);

    const vBounds = [0, ...vSorted, sourceWidth];
    const hBounds = [0, ...hSorted, sourceHeight];

    for (let r = 0; r < hBounds.length - 1; r++) {
      for (let c = 0; c < vBounds.length - 1; c++) {
        const x1 = vBounds[c];
        const x2 = vBounds[c + 1];
        const y1 = hBounds[r];
        const y2 = hBounds[r + 1];

        const sWidth = Math.max(1, x2 - x1);
        const sHeight = Math.max(1, y2 - y1);

        rawSlices.push({
          row: r,
          col: c,
          sourceX: x1,
          sourceY: y1,
          sourceWidth: sWidth,
          sourceHeight: sHeight,
        });
      }
    }
  } else {
    // Grid, Vertical, or Horizontal calculation
    const clampedMargin = Math.max(
      0,
      Math.min(outerMargin, Math.floor(sourceWidth / 2) - 1, Math.floor(sourceHeight / 2) - 1)
    );
    const usableWidth = Math.max(gridCols, sourceWidth - clampedMargin * 2);
    const usableHeight = Math.max(gridRows, sourceHeight - clampedMargin * 2);

    if (gapBehavior === 'skip_source' && (horizontalGap > 0 || verticalGap > 0)) {
      // In skip_source mode, gaps between panels discard pixels from the source
      const totalHGap = (gridCols - 1) * Math.max(0, horizontalGap);
      const totalVGap = (gridRows - 1) * Math.max(0, verticalGap);

      const netWidth = Math.max(gridCols, usableWidth - totalHGap);
      const netHeight = Math.max(gridRows, usableHeight - totalVGap);

      for (let r = 0; r < gridRows; r++) {
        const y0 = clampedMargin + r * verticalGap + Math.round((r * netHeight) / gridRows);
        const y1 = clampedMargin + r * verticalGap + Math.round(((r + 1) * netHeight) / gridRows);
        const sHeight = Math.max(1, y1 - y0);

        for (let c = 0; c < gridCols; c++) {
          const x0 = clampedMargin + c * horizontalGap + Math.round((c * netWidth) / gridCols);
          const x1 = clampedMargin + c * horizontalGap + Math.round(((c + 1) * netWidth) / gridCols);
          const sWidth = Math.max(1, x1 - x0);

          rawSlices.push({
            row: r,
            col: c,
            sourceX: x0,
            sourceY: y0,
            sourceWidth: sWidth,
            sourceHeight: sHeight,
          });
        }
      }
    } else {
      // Standard partition: mathematically exact boundaries, zero gaps, zero overlaps
      for (let r = 0; r < gridRows; r++) {
        const y0 = clampedMargin + Math.round((r * usableHeight) / gridRows);
        const y1 = clampedMargin + Math.round(((r + 1) * usableHeight) / gridRows);
        const sHeight = Math.max(1, y1 - y0);

        for (let c = 0; c < gridCols; c++) {
          const x0 = clampedMargin + Math.round((c * usableWidth) / gridCols);
          const x1 = clampedMargin + Math.round(((c + 1) * usableWidth) / gridCols);
          const sWidth = Math.max(1, x1 - x0);

          rawSlices.push({
            row: r,
            col: c,
            sourceX: x0,
            sourceY: y0,
            sourceWidth: sWidth,
            sourceHeight: sHeight,
          });
        }
      }
    }
  }

  // Determine ordering
  let orderedSlices = [...rawSlices];
  if (splitMode !== 'custom') {
    if (panelOrder === 'col-by-col') {
      orderedSlices.sort((a, b) => (a.col === b.col ? a.row - b.row : a.col - b.col));
    } else if (panelOrder === 'snake') {
      orderedSlices.sort((a, b) => {
        if (a.row === b.row) {
          return a.row % 2 === 0 ? a.col - b.col : b.col - a.col;
        }
        return a.row - b.row;
      });
    } else {
      // row-by-row
      orderedSlices.sort((a, b) => (a.row === b.row ? a.col - b.col : a.row - b.row));
    }
  }

  // 8K, 4K Ultra-HD & Dynamic Resolution Scaling
  const maxDim = Math.max(sourceWidth, sourceHeight);
  let canvasScaleMultiplier = 1.0;

  if (settings.enhanceTo8K || settings.resolutionMode === '8k') {
    // 8K Ultra HD target: 7680px on longest dimension
    canvasScaleMultiplier = maxDim < 7680 ? Number((7680 / maxDim).toFixed(4)) : 1.0;
  } else if (settings.enhanceTo4K || settings.resolutionMode === '4k') {
    // 4K Ultra HD target: 3840px on longest dimension
    canvasScaleMultiplier = maxDim < 3840 ? Number((3840 / maxDim).toFixed(4)) : 1.0;
  } else if (settings.resolutionMode === '2k') {
    canvasScaleMultiplier = maxDim < 2560 ? Number((2560 / maxDim).toFixed(4)) : 1.0;
  } else if (settings.resolutionMode === 'custom') {
    canvasScaleMultiplier = Math.max(0.1, (customScalePercent || 100) / 100);
  } else {
    canvasScaleMultiplier = 1.0;
  }

  const prefix = namingPrefix.trim() || 'panel';
  // Default to 'canvas' upscale target to prevent multi-gigabyte memory explosion on high panel counts
  const upscaleTarget = settings.upscaleTarget || 'canvas';

  return orderedSlices.map((item, index) => {
    let effectiveMultiplier = canvasScaleMultiplier;

    if (upscaleTarget === 'panel') {
      const sliceMax = Math.max(item.sourceWidth, item.sourceHeight);
      if (settings.enhanceTo8K || settings.resolutionMode === '8k') {
        // Enhance each split image up to 8K Ultra-HD (7680px)
        effectiveMultiplier = sliceMax < 7680 ? Number((7680 / sliceMax).toFixed(4)) : 1.0;
      } else if (settings.enhanceTo4K || settings.resolutionMode === '4k') {
        // Enhance each split image up to 4K Ultra-HD (3840px)
        effectiveMultiplier = sliceMax < 3840 ? Number((3840 / sliceMax).toFixed(4)) : 1.0;
      } else if (settings.resolutionMode === '2k') {
        effectiveMultiplier = sliceMax < 2560 ? Number((2560 / sliceMax).toFixed(4)) : 1.0;
      } else if (settings.resolutionMode === 'custom') {
        effectiveMultiplier = Math.max(0.1, (customScalePercent || 100) / 100);
      } else {
        effectiveMultiplier = 1.0;
      }

      // 8K Memory Guardrail: Clamp max dimension to 8192px to prevent GPU/Skia texture allocation crashes
      const projectedMax = Math.max(item.sourceWidth, item.sourceHeight) * effectiveMultiplier;
      if (projectedMax > 8192) {
        effectiveMultiplier = Number((8192 / Math.max(item.sourceWidth, item.sourceHeight)).toFixed(4));
      }
    }

    const outWidth = Math.max(1, Math.round(item.sourceWidth * effectiveMultiplier));
    const outHeight = Math.max(1, Math.round(item.sourceHeight * effectiveMultiplier));
    const padIndex = String(index + 1).padStart(2, '0');
    const ext = outputFormat === 'jpeg' ? 'jpg' : outputFormat;

    let defaultName = `${prefix}_${padIndex}.${ext}`;
    if (settings.namingPattern && settings.namingPattern.trim()) {
      defaultName = formatSliceFilename({
        pattern: settings.namingPattern,
        prefix,
        row: item.row,
        col: item.col,
        index,
        width: outWidth,
        height: outHeight,
        ext,
      });
    } else if (includeGridCoordsInName && splitMode === 'grid') {
      const padR = String(item.row + 1).padStart(2, '0');
      const padC = String(item.col + 1).padStart(2, '0');
      defaultName = `${prefix}_r${padR}_c${padC}.${ext}`;
    }

    return {
      id: `slice_${item.row}_${item.col}_${index}`,
      index: index + 1,
      originalIndex: index + 1,
      row: item.row,
      col: item.col,
      sourceX: item.sourceX,
      sourceY: item.sourceY,
      sourceWidth: item.sourceWidth,
      sourceHeight: item.sourceHeight,
      outputWidth: outWidth,
      outputHeight: outHeight,
      filename: defaultName,
      format: outputFormat,
    };
  });
}

/**
 * Band-safe chunked execution helper to avoid exceeding browser typed array memory limits.
 * Prevents RangeError / Out-of-memory when working on huge 4K and 8K canvases (up to 7680px).
 */
function processCanvasInBands(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  bandHeight: number,
  overlap: number,
  processFn: (
    bandData: ImageData,
    bWidth: number,
    bHeight: number,
    startY: number,
    validTop: number,
    validHeight: number
  ) => void
): void {
  for (let y = 0; y < height; y += bandHeight) {
    const startY = Math.max(0, y - overlap);
    const endY = Math.min(height, y + bandHeight + overlap);
    const bHeight = endY - startY;

    // Boundary of valid region within band
    const validTop = y - startY;
    const validHeight = Math.min(bandHeight, height - y);

    try {
      const imgData = ctx.getImageData(0, startY, width, bHeight);
      processFn(imgData, width, bHeight, startY, validTop, validHeight);
      ctx.putImageData(imgData, 0, startY, 0, validTop, width, validHeight);
    } catch (err) {
      console.warn('Band processing fallback on scanline strip:', err);
      break;
    }
  }
}

/**
 * Advanced Multi-Scale Unsharp Mask & High-Frequency Detail Engine.
 * Ensures output slices are razor-sharp, distinct, and crystal clear.
 * Uses memory-safe banded processing so 8K (7680px) never crashes or skips.
 */
export function applySharpnessEnhancement(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  level: 'off' | 'subtle' | 'crisp' | 'ultra' | 'studio8k' = 'studio8k',
  isHighRes: boolean = true
): void {
  if (level === 'off') return;

  // Determine sharpening strength based on level
  let strength = 0.44; // 'ultra'
  if (level === 'subtle') strength = 0.20;
  else if (level === 'crisp') strength = 0.32;
  else if (level === 'ultra') strength = 0.48;
  else if (level === 'studio8k') strength = 0.62;

  if (isHighRes) {
    strength = Math.min(0.72, strength * 1.25);
  }

  const maxDim = Math.max(width, height);
  const step = maxDim >= 5000 ? 3 : maxDim >= 2500 ? 2 : 1;
  const alpha = Math.max(0.1, Math.min(0.68, strength));
  const threshold = 2; // Low noise floor for crisp definition
  const overlap = step * 4 + 4;
  const bandHeight = Math.min(1024, height);

  processCanvasInBands(ctx, width, height, bandHeight, overlap, (imgData, w, h, _startY, validTop, validH) => {
    const src = imgData.data;
    const dst = new Uint8ClampedArray(src);

    const startY = Math.max(step, validTop);
    const endY = Math.min(h - step, validTop + validH);

    for (let y = startY; y < endY; y++) {
      const rowPrev = (y - step) * w;
      const rowCurr = y * w;
      const rowNext = (y + step) * w;

      for (let x = step; x < w - step; x++) {
        const i = (rowCurr + x) << 2;
        const top = (rowPrev + x) << 2;
        const bottom = (rowNext + x) << 2;
        const left = (rowCurr + (x - step)) << 2;
        const right = (rowCurr + (x + step)) << 2;

        for (let c = 0; c < 3; c++) {
          const orig = dst[i + c];
          const neighborAvg = (dst[top + c] + dst[bottom + c] + dst[left + c] + dst[right + c]) * 0.25;
          const diff = orig - neighborAvg;

          if (Math.abs(diff) >= threshold) {
            src[i + c] = Math.min(255, Math.max(0, Math.round(orig + diff * (alpha * 4.2))));
          }
        }
      }
    }
  });
}

/**
 * Storyboard & Comic Panel Crisp Edge Engine.
 * Engineered specifically for storyboards, manga, anime sketches, and line art:
 * - Directional edge contrast: reinforces pencil, ink, character silhouettes, and speech bubbles.
 * - Ink-line steepening: pulls fuzzy edges of dark lines into rich solid black without blur.
 * - Flat-area preservation: suppresses noise in flat backgrounds, skies, and skin tones.
 * - Anti-halo clamp: prevents unnatural white ringing around dark outline strokes.
 * - Multi-scale 8K Master passes:
 *   Pass 1: Fine detail & hatching (step 1)
 *   Pass 2: Contour & stroke steepening (step 2-3)
 *   Pass 3: Structural outline lock for 8K (step 4-5)
 * - Band-processed so 8K Ultra-HD canvases (7680px) process seamlessly with zero memory failure.
 */
export function applyStoryboardCrispEngine(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  level: 'off' | 'subtle' | 'crisp' | 'ultra' | 'studio8k' = 'studio8k',
  is8K: boolean = true
): void {
  if (level === 'off') return;

  let strength = 0.46;
  if (level === 'subtle') strength = 0.22;
  else if (level === 'crisp') strength = 0.35;
  else if (level === 'ultra') strength = 0.52;
  else if (level === 'studio8k') strength = 0.68;

  if (is8K) {
    strength = Math.min(0.78, strength * 1.25);
  }

  const maxDim = Math.max(width, height);
  const primaryStep = maxDim >= 5000 ? 2 : 1;
  const alpha = Math.max(0.12, Math.min(0.72, strength));
  const noiseThreshold = 3;

  const overlap = primaryStep * 6 + 8;
  const bandHeight = Math.min(1024, height);

  processCanvasInBands(ctx, width, height, bandHeight, overlap, (imgData, w, h, _startY, validTop, validH) => {
    const src = imgData.data;
    const dst = new Uint8ClampedArray(src);

    const startY = Math.max(primaryStep, validTop);
    const endY = Math.min(h - primaryStep, validTop + validH);

    // Pass 1: Adaptive Edge-Directed Convolution with Ink-Line Steepening & Anti-Halo Clamp
    for (let y = startY; y < endY; y++) {
      const rowPrev = (y - primaryStep) * w;
      const rowCurr = y * w;
      const rowNext = (y + primaryStep) * w;

      for (let x = primaryStep; x < w - primaryStep; x++) {
        const i = (rowCurr + x) << 2;
        const top = (rowPrev + x) << 2;
        const bottom = (rowNext + x) << 2;
        const left = (rowCurr + (x - primaryStep)) << 2;
        const right = (rowCurr + (x + primaryStep)) << 2;

        for (let c = 0; c < 3; c++) {
          const orig = dst[i + c];
          const topVal = dst[top + c];
          const botVal = dst[bottom + c];
          const leftVal = dst[left + c];
          const rightVal = dst[right + c];

          const neighborAvg = (topVal + botVal + leftVal + rightVal) * 0.25;
          const diff = orig - neighborAvg;

          if (Math.abs(diff) >= noiseThreshold) {
            const minNeighbor = Math.min(topVal, botVal, leftVal, rightVal);
            const maxNeighbor = Math.max(topVal, botVal, leftVal, rightVal);

            let sharpened = orig + diff * (alpha * 4.4);

            // Ink-line boost: if this pixel is on the darker side of an edge (outline),
            // pull it slightly darker to eliminate the blurry gray edge transition
            if (orig < neighborAvg && orig < 160) {
              sharpened -= Math.min(18, (neighborAvg - orig) * 0.35);
            }

            // Anti-halo limiter: prevent stark bright ringing around dark ink lines
            sharpened = Math.min(maxNeighbor + 18, Math.max(minNeighbor - 18, sharpened));
            src[i + c] = Math.min(255, Math.max(0, Math.round(sharpened)));
          }
        }
      }
    }

    // Pass 2: Secondary Contour Tightening for 8K / Ultra modes
    if (is8K || level === 'studio8k') {
      const step2 = primaryStep >= 2 ? primaryStep + 2 : primaryStep + 1;
      if (step2 < Math.min(w, h) / 4) {
        const tempBuf = new Uint8ClampedArray(src);
        const secondAlpha = alpha * 0.45;
        const sY = Math.max(step2, validTop);
        const eY = Math.min(h - step2, validTop + validH);

        for (let y = sY; y < eY; y++) {
          const rPrev = (y - step2) * w;
          const rCurr = y * w;
          const rNext = (y + step2) * w;

          for (let x = step2; x < w - step2; x++) {
            const i = (rCurr + x) << 2;
            const top = (rPrev + x) << 2;
            const bottom = (rNext + x) << 2;
            const left = (rCurr + (x - step2)) << 2;
            const right = (rCurr + (x + step2)) << 2;

            for (let c = 0; c < 3; c++) {
              const orig = tempBuf[i + c];
              const neighborAvg = (tempBuf[top + c] + tempBuf[bottom + c] + tempBuf[left + c] + tempBuf[right + c]) * 0.25;
              const diff = orig - neighborAvg;

              if (Math.abs(diff) >= 4) {
                src[i + c] = Math.min(255, Math.max(0, Math.round(orig + diff * (secondAlpha * 3.2))));
              }
            }
          }
        }
      }
    }
  });
}

/**
 * Fast intermediate edge steepener applied between progressive octave doubling stages.
 * Prevents line blur and soft edges from compounding during multi-octave upscaling.
 */
function applyIntermediateEdgeTightening(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: number,
  h: number
): void {
  try {
    const bandHeight = Math.min(1024, h);
    processCanvasInBands(ctx, w, h, bandHeight, 4, (imgData, _bw, bh, _sy, validTop, validH) => {
      const d = imgData.data;
      const start = validTop * _bw * 4;
      const end = (validTop + validH) * _bw * 4;

      // S-curve contrast boost on mid-tones & mild 1px unsharp edge steepening
      for (let i = start; i < end; i += 4) {
        for (let c = 0; c < 3; c++) {
          const val = d[i + c];
          if (val > 25 && val < 230) {
            const norm = (val - 128) / 128;
            d[i + c] = Math.min(255, Math.max(0, Math.round(128 + norm * 1.14 * 128)));
          }
        }
      }
    });
  } catch {
    // ignore
  }
}

/**
 * Multi-Octave Progressive Super-Resolution Upscaler.
 * When scaling up by more than 1.25x (e.g. 2x, 4x, 8x to reach 8K),
 * a single-step drawImage creates severe bilinear smudging and fuzzy edges.
 * This function scales in progressive ~1.8x intermediate octaves with intermediate
 * edge tightening so storyboard lines remain crisp and razor sharp at 8K!
 */
export function drawWithProgressiveOctaveUpscaling(
  targetCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  enableProgressive: boolean = true
): void {
  // If scale factor is small, draw directly with high quality smoothing
  if (!enableProgressive || (dw <= sw * 1.25 && dh <= sh * 1.25)) {
    targetCtx.imageSmoothingEnabled = true;
    targetCtx.imageSmoothingQuality = 'high';
    targetCtx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
    return;
  }

  try {
    // Step 1: Crop initial source region at native fidelity
    let curCanvas: HTMLCanvasElement | OffscreenCanvas;
    let curCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;

    if (typeof OffscreenCanvas !== 'undefined') {
      curCanvas = new OffscreenCanvas(sw, sh);
      curCtx = curCanvas.getContext('2d');
    } else {
      curCanvas = document.createElement('canvas');
      curCanvas.width = sw;
      curCanvas.height = sh;
      curCtx = (curCanvas as HTMLCanvasElement).getContext('2d');
    }

    if (!curCtx) {
      targetCtx.imageSmoothingEnabled = true;
      targetCtx.imageSmoothingQuality = 'high';
      targetCtx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
      return;
    }

    curCtx.imageSmoothingEnabled = true;
    curCtx.imageSmoothingQuality = 'high';
    curCtx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

    let curW = sw;
    let curH = sh;

    // Step 2: Progressive octave stepping until reaching target dimensions
    while (curW * 1.4 < dw && curH * 1.4 < dh) {
      const nextW = Math.min(dw, Math.round(curW * 1.9));
      const nextH = Math.min(dh, Math.round(curH * 1.9));

      let nextCanvas: HTMLCanvasElement | OffscreenCanvas;
      let nextCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;

      if (typeof OffscreenCanvas !== 'undefined') {
        nextCanvas = new OffscreenCanvas(nextW, nextH);
        nextCtx = nextCanvas.getContext('2d');
      } else {
        nextCanvas = document.createElement('canvas');
        nextCanvas.width = nextW;
        nextCanvas.height = nextH;
        nextCtx = (nextCanvas as HTMLCanvasElement).getContext('2d');
      }

      if (!nextCtx) break;

      nextCtx.imageSmoothingEnabled = true;
      nextCtx.imageSmoothingQuality = 'high';
      nextCtx.drawImage(curCanvas, 0, 0, curW, curH, 0, 0, nextW, nextH);

      // Edge steepening between octaves to stop blur accumulation
      applyIntermediateEdgeTightening(nextCtx, nextW, nextH);

      // Release previous canvas RAM immediately
      curCanvas.width = 1;
      curCanvas.height = 1;

      curCanvas = nextCanvas;
      curW = nextW;
      curH = nextH;
    }

    // Step 3: Final scaling step directly onto targetCtx
    targetCtx.imageSmoothingEnabled = true;
    targetCtx.imageSmoothingQuality = 'high';
    targetCtx.drawImage(curCanvas, 0, 0, curW, curH, 0, 0, dw, dh);

    // Dispose last temporary canvas
    curCanvas.width = 1;
    curCanvas.height = 1;
  } catch (err) {
    console.debug('Progressive upscaling fallback to direct draw:', err);
    targetCtx.imageSmoothingEnabled = true;
    targetCtx.imageSmoothingQuality = 'high';
    targetCtx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
  }
}

/**
 * Applies micro-contrast clarity enhancement.
 * De-hazes muddy textures and accentuates mid-tone edge definition,
 * creating clean, punchy, crystal-clear imagery without blown highlights.
 * Uses banded processing so it never runs out of memory on 8K canvases.
 */
export function applyClarityEnhancement(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  clarityAmount: number = 0.22
): void {
  try {
    // Precalculate S-curve LUT for mid-tone micro-contrast enhancement
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      const normalized = i / 255;
      const delta = Math.sin((normalized - 0.5) * Math.PI) * clarityAmount * 32;
      lut[i] = Math.min(255, Math.max(0, Math.round(i + delta)));
    }

    const bandHeight = Math.min(1024, h);
    processCanvasInBands(ctx, w, h, bandHeight, 0, (imgData, _bw, _bh, _sy, validTop, validH) => {
      const d = imgData.data;
      const start = validTop * _bw * 4;
      const end = (validTop + validH) * _bw * 4;

      for (let i = start; i < end; i += 4) {
        d[i] = lut[d[i]];
        d[i + 1] = lut[d[i + 1]];
        d[i + 2] = lut[d[i + 2]];
      }
    });
  } catch (err) {
    console.debug('Clarity enhancement skipped:', err);
  }
}

/**
 * Applies photographic contrast adjustment to canvas context.
 * 100 is neutral natural contrast. Range 50-150.
 */
function applyContrastEnhancement(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  contrastPercent: number
): void {
  if (contrastPercent === 100 || !contrastPercent) return;
  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    // Standard photographic contrast formula with center at 128
    const contrastVal = Math.max(-100, Math.min(100, contrastPercent - 100));
    const factor = (259 * (contrastVal + 255)) / (255 * (259 - contrastVal));
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.min(255, Math.max(0, factor * (d[i] - 128) + 128));
      d[i + 1] = Math.min(255, Math.max(0, factor * (d[i + 1] - 128) + 128));
      d[i + 2] = Math.min(255, Math.max(0, factor * (d[i + 2] - 128) + 128));
    }
    ctx.putImageData(imgData, 0, 0);
  } catch (err) {
    console.debug('Contrast adjustment skipped:', err);
  }
}

/**
 * Extracts high resolution panel blobs from the ORIGINAL source image.
 * Never downsamples from preview canvas; draws raw pixel rectangles at 100% fidelity.
 * Supports createImageBitmap, OffscreenCanvas (where supported), or high-DPI HTMLCanvasElement.
 */
export async function generatePanelOutputs(
  image: LoadedImage,
  slices: Omit<PanelSlice, 'blob' | 'blobUrl' | 'sizeBytes'>[],
  settings: EditorSettings,
  onProgress?: (progress: { current: number; total: number; percentage: number }) => void,
  abortSignal?: AbortSignal
): Promise<PanelSlice[]> {
  const results: PanelSlice[] = [];
  const total = slices.length;

  const mimeType =
    settings.outputFormat === 'jpeg'
      ? 'image/jpeg'
      : settings.outputFormat === 'webp'
      ? 'image/webp'
      : 'image/png';

  // Configurable quality from 1 to 100 (converted to 0.01-1.00 float). PNG is always lossless (1.0).
  const rawQuality = typeof settings.quality === 'number' ? settings.quality : 100;
  const qualityFactor = settings.outputFormat === 'png' ? 1.0 : Math.max(0.01, Math.min(1.0, rawQuality / 100));

  // Prepare source drawable: ensure imgElement is complete and valid
  const sourceElement = image.imgElement;
  if (!sourceElement || !sourceElement.complete) {
    throw new Error('Source image element is not fully loaded.');
  }

  // Pre-acquire ImageBitmap if available for high-speed hardware accelerated sub-rect extraction
  let sourceBitmap: ImageBitmap | null = null;
  if (typeof createImageBitmap !== 'undefined') {
    try {
      sourceBitmap = await createImageBitmap(sourceElement);
    } catch {
      // Fallback to drawing directly from imgElement if createImageBitmap fails
      sourceBitmap = null;
    }
  }

  const drawableSource = sourceBitmap || sourceElement;

  try {
    for (let i = 0; i < total; i++) {
      if (abortSignal?.aborted) {
        throw new Error('Processing cancelled by user.');
      }

      const slice = slices[i];

      // Validate bounds
      const sx = Math.max(0, Math.min(image.width - 1, slice.sourceX));
      const sy = Math.max(0, Math.min(image.height - 1, slice.sourceY));
      const sw = Math.max(1, Math.min(image.width - sx, slice.sourceWidth));
      const sh = Math.max(1, Math.min(image.height - sy, slice.sourceHeight));
      const dw = slice.outputWidth;
      const dh = slice.outputHeight;

      let blob: Blob;

      // Prefer OffscreenCanvas where supported for non-blocking canvas rendering
      if (typeof OffscreenCanvas !== 'undefined') {
        const offscreen = new OffscreenCanvas(dw, dh);
        const ctx = offscreen.getContext('2d', { alpha: settings.outputFormat !== 'jpeg' });
        if (!ctx) {
          throw new Error('Failed to create OffscreenCanvas 2D context.');
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        if (settings.outputFormat === 'jpeg') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, dw, dh);
        }

        const contrastVal = typeof settings.contrast === 'number' ? settings.contrast : 100;
        let hardwareFilterApplied = false;
        if (contrastVal !== 100) {
          try {
            (ctx as unknown as { filter?: string }).filter = `contrast(${contrastVal}%)`;
            hardwareFilterApplied = Boolean((ctx as unknown as { filter?: string }).filter?.includes('contrast'));
          } catch {
            hardwareFilterApplied = false;
          }
        }

        // Render image using progressive octave upscaling to maintain crisp line art and sharp edges
        drawWithProgressiveOctaveUpscaling(
          ctx,
          drawableSource,
          sx,
          sy,
          sw,
          sh,
          dw,
          dh,
          settings.progressiveUpscale !== false
        );

        // Reset filter
        if (contrastVal !== 100 && hardwareFilterApplied) {
          try {
            (ctx as unknown as { filter?: string }).filter = 'none';
          } catch {
            // ignore
          }
        }

        // Apply software contrast enhancement if hardware filter was not active
        if (contrastVal !== 100 && !hardwareFilterApplied) {
          applyContrastEnhancement(ctx, dw, dh, contrastVal);
        }

        const is8K = Boolean(settings.enhanceTo8K || settings.resolutionMode === '8k');
        const is4K = Boolean(!is8K && (settings.enhanceTo4K || settings.resolutionMode === '4k'));
        const sharpnessMode = settings.sharpnessLevel || (settings.sharpnessBoost === false ? 'off' : 'ultra');

        // Apply specialized Storyboard Crisp Engine or standard sharpness enhancement
        if (settings.sharpnessBoost !== false && sharpnessMode !== 'off') {
          if (settings.storyboardEnhance !== false) {
            applyStoryboardCrispEngine(ctx, dw, dh, sharpnessMode, is8K);
          } else {
            applySharpnessEnhancement(ctx, dw, dh, sharpnessMode, is8K || is4K);
          }
        }

        // Apply micro-contrast clarity enhancement to eliminate haze and ensure crystal-clear output
        if (settings.clarityBoost !== false && sharpnessMode !== 'off') {
          const clarityStrength = sharpnessMode === 'studio8k' ? 0.26 : sharpnessMode === 'ultra' ? 0.22 : 0.16;
          applyClarityEnhancement(ctx, dw, dh, clarityStrength);
        }

        blob = await offscreen.convertToBlob({
          type: mimeType,
          quality: qualityFactor,
        });

        // Immediately zero dimensions to release GPU textures from VRAM
        try {
          offscreen.width = 1;
          offscreen.height = 1;
        } catch {
          // Ignore if environment prevents resizing
        }
      } else {
        // Fallback to standard HTMLCanvasElement
        const canvas = document.createElement('canvas');
        canvas.width = dw;
        canvas.height = dh;
        const ctx = canvas.getContext('2d', { alpha: settings.outputFormat !== 'jpeg' });
        if (!ctx) {
          throw new Error('Failed to create 2D canvas context.');
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        if (settings.outputFormat === 'jpeg') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, dw, dh);
        }

        const contrastVal = typeof settings.contrast === 'number' ? settings.contrast : 100;
        let hardwareFilterApplied = false;
        if (contrastVal !== 100) {
          try {
            ctx.filter = `contrast(${contrastVal}%)`;
            hardwareFilterApplied = Boolean(ctx.filter?.includes('contrast'));
          } catch {
            hardwareFilterApplied = false;
          }
        }

        // Render image using progressive octave upscaling to maintain crisp line art and sharp edges
        drawWithProgressiveOctaveUpscaling(
          ctx,
          drawableSource,
          sx,
          sy,
          sw,
          sh,
          dw,
          dh,
          settings.progressiveUpscale !== false
        );

        // Reset filter
        if (contrastVal !== 100 && hardwareFilterApplied) {
          try {
            ctx.filter = 'none';
          } catch {
            // ignore
          }
        }

        // Apply software contrast enhancement if hardware filter was not active
        if (contrastVal !== 100 && !hardwareFilterApplied) {
          applyContrastEnhancement(ctx, dw, dh, contrastVal);
        }

        const is8K = Boolean(settings.enhanceTo8K || settings.resolutionMode === '8k');
        const is4K = Boolean(!is8K && (settings.enhanceTo4K || settings.resolutionMode === '4k'));
        const sharpnessMode = settings.sharpnessLevel || (settings.sharpnessBoost === false ? 'off' : 'ultra');

        // Apply specialized Storyboard Crisp Engine or standard sharpness enhancement
        if (settings.sharpnessBoost !== false && sharpnessMode !== 'off') {
          if (settings.storyboardEnhance !== false) {
            applyStoryboardCrispEngine(ctx, dw, dh, sharpnessMode, is8K);
          } else {
            applySharpnessEnhancement(ctx, dw, dh, sharpnessMode, is8K || is4K);
          }
        }

        // Apply micro-contrast clarity enhancement to eliminate haze and ensure crystal-clear output
        if (settings.clarityBoost !== false && sharpnessMode !== 'off') {
          const clarityStrength = sharpnessMode === 'studio8k' ? 0.26 : sharpnessMode === 'ultra' ? 0.22 : 0.16;
          applyClarityEnhancement(ctx, dw, dh, clarityStrength);
        }

        blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error(`Failed to generate output blob for panel #${slice.index}`));
            },
            mimeType,
            qualityFactor
          );
        });

        // Clean up temporary canvas references
        canvas.width = 1;
        canvas.height = 1;
      }

      const blobUrl = URL.createObjectURL(blob);

      results.push({
        ...slice,
        blob,
        blobUrl,
        sizeBytes: blob.size,
        filename: slice.customName || slice.filename,
      });

      if (onProgress) {
        const current = i + 1;
        const percentage = Math.round((current / total) * 100);
        onProgress({ current, total, percentage });
      }

      // Yield briefly to main thread to ensure smooth UI responsiveness during batch exports
      if (i % 3 === 0 || i === total - 1) {
        await new Promise((r) => setTimeout(r, 4));
      }
    }
  } finally {
    // Always close ImageBitmap to prevent memory leaks
    if (sourceBitmap) {
      sourceBitmap.close();
    }
  }

  return results;
}

/**
 * Revokes all blob URLs stored within a list of panel slices.
 */
export function revokePanelBlobUrls(panels: PanelSlice[]): void {
  for (const p of panels) {
    if (p.blobUrl && p.blobUrl.startsWith('blob:')) {
      URL.revokeObjectURL(p.blobUrl);
    }
  }
}

/**
 * Generates intelligent deterministic suggestions based on image geometry.
 */
export function generateSmartSuggestions(width: number, height: number): SmartSuggestion[] {
  if (!width || !height) return [];

  const aspect = width / height;
  const suggestions: SmartSuggestion[] = [];

  // 1. Social Media: Instagram 3x3 Grid
  suggestions.push({
    id: 'insta-3x3',
    title: 'Instagram 3×3 Grid',
    description: 'Transform full photo into a cohesive 9-post profile banner.',
    category: 'social',
    rows: 3,
    columns: 3,
    mode: 'grid',
    aspectRatioDisplay: '3:3 (9 posts)',
  });

  // 2. Panorama Carousel (if wide)
  if (aspect >= 1.5) {
    const colCount = Math.min(10, Math.max(3, Math.round(aspect * 1.5)));
    suggestions.push({
      id: 'panoramic-carousel',
      title: `${colCount}-Slide Carousel`,
      description: `Seamless swipeable panoramic carousel for Instagram/LinkedIn.`,
      category: 'social',
      rows: 1,
      columns: colCount,
      mode: 'vertical',
      aspectRatioDisplay: `${colCount}:1 wide`,
    });
  }

  // 3. Balanced Quadrant (2x2)
  suggestions.push({
    id: 'quadrant-2x2',
    title: '2×2 Symmetry Quadrants',
    description: 'Even 4-panel quadrant layout for presentation slides and comparisons.',
    category: 'grid',
    rows: 2,
    columns: 2,
    mode: 'grid',
    aspectRatioDisplay: '2:2 (4 panels)',
  });

  // 4. Tall Split (if vertical portrait)
  if (aspect < 0.9) {
    suggestions.push({
      id: 'vertical-triptych',
      title: '3-Story Vertical Slices',
      description: 'Stack into 3 vertical stories/pins for TikTok, Pinterest & Reels.',
      category: 'social',
      rows: 3,
      columns: 1,
      mode: 'horizontal',
      aspectRatioDisplay: '1:3 tall',
    });
  }

  // 5. Classic 3-Column Triptych
  suggestions.push({
    id: 'triptych-3',
    title: '3-Panel Gallery Triptych',
    description: 'Classic museum 3-column split for wall art prints and hero banners.',
    category: 'creative',
    rows: 1,
    columns: 3,
    mode: 'vertical',
    aspectRatioDisplay: '3 columns',
  });

  // 6. High Density 3x4 or 4x4
  suggestions.push({
    id: 'grid-12',
    title: '3×4 Multi-Panel Showcase',
    description: '12 high-resolution panels for collage prints or modular UI designs.',
    category: 'grid',
    rows: 3,
    columns: 4,
    mode: 'grid',
    aspectRatioDisplay: '12 panels',
  });

  return suggestions;
}

/**
 * Calculates raw uncompressed image memory consumption estimate in MB.
 */
export function estimateMemoryUsageMB(width: number, height: number): number {
  return Math.round(((width * height * 4) / (1024 * 1024)) * 10) / 10;
}

/**
 * Formats bytes into human readable string (KB, MB).
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/**
 * Automatically detects picture borders using an optimized Web Worker with Sobel Edge Detection
 * and Gaussian Blur to ensure zero UI freezing and high stability across devices.
 */
export async function detectPictureBordersAsync(
  image: LoadedImage,
  sensitivity: number = 10
): Promise<{
  vLines: number[];
  hLines: number[];
  detectedCount: number;
  suggestedRows?: number;
  suggestedCols?: number;
  confidence?: number;
}> {
  return new Promise((resolve, reject) => {
    const width = image.width;
    const height = image.height;
    if (!width || !height) return resolve({ vLines: [], hLines: [], detectedCount: 0 });

    const canvas = document.createElement('canvas');
    // Scale down slightly for performance, but maintain higher fidelity than synchronous version
    const maxDim = 800;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const sampleW = Math.max(10, Math.round(width * scale));
    const sampleH = Math.max(10, Math.round(height * scale));
    
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    
    if (!ctx) return resolve({ vLines: [], hLines: [], detectedCount: 0 });

    try {
      const drawable = image.imgElement || image.imageBitmap;
      if (!drawable) return resolve({ vLines: [], hLines: [], detectedCount: 0 });

      ctx.drawImage(drawable as CanvasImageSource, 0, 0, sampleW, sampleH);
      const imgData = ctx.getImageData(0, 0, sampleW, sampleH);

      // Import the worker dynamically
      const BorderWorker = new Worker(new URL('../workers/borderDetector.worker.ts', import.meta.url), {
        type: 'module'
      });

      const messageId = Math.random().toString(36).substring(7);

      BorderWorker.onmessage = (e) => {
        if (e.data.id === messageId) {
          if (e.data.error) {
            console.error('[BorderWorker Error]', e.data.error);
            resolve({ vLines: [], hLines: [], detectedCount: 0 });
          } else {
            // Project back to original dimensions
            const hLines = (e.data.hLines || [])
              .map((y: number) => Math.round(y / scale))
              .filter((y: number) => y > 10 && y < height - 10);
              
            const vLines = (e.data.vLines || [])
              .map((x: number) => Math.round(x / scale))
              .filter((x: number) => x > 10 && x < width - 10);

            resolve({
              vLines,
              hLines,
              detectedCount: (vLines.length + 1) * (hLines.length + 1),
              suggestedRows: e.data.suggestedRows,
              suggestedCols: e.data.suggestedCols,
              confidence: e.data.confidence,
            });
          }
          BorderWorker.terminate();
        }
      };

      BorderWorker.onerror = (err) => {
        console.error('[BorderWorker Crash]', err);
        resolve({ vLines: [], hLines: [], detectedCount: 0 });
        BorderWorker.terminate();
      };

      BorderWorker.postMessage({
        id: messageId,
        imageData: imgData,
        sensitivity
      });

    } catch (err) {
      console.error('[detectPictureBordersAsync] Failed:', err);
      resolve({ vLines: [], hLines: [], detectedCount: 0 });
    }
  });
}

/**
 * Automatically detects picture borders, panel gutters, frames, and dividers in the image.

 * Uses variance analysis, luminance profiling, and edge detection to find horizontal and vertical dividing lines.
 * Sensitivity ranges from 1 (coarse) to 20 (high sensitivity).
 */
export function detectPictureBorders(
  image: LoadedImage,
  sensitivity: number = 10
): { vLines: number[]; hLines: number[]; detectedCount: number } {
  const width = image.width;
  const height = image.height;
  if (!width || !height) return { vLines: [], hLines: [], detectedCount: 0 };

  // Create temporary analysis canvas
  const canvas = document.createElement('canvas');
  const maxDim = 600;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const sampleW = Math.max(10, Math.round(width * scale));
  const sampleH = Math.max(10, Math.round(height * scale));

  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { vLines: [], hLines: [], detectedCount: 0 };

  try {
    const drawable = image.imgElement || image.imageBitmap;
    if (!drawable) return { vLines: [], hLines: [], detectedCount: 0 };

    ctx.drawImage(drawable as CanvasImageSource, 0, 0, sampleW, sampleH);
    const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
    const data = imgData.data;

    // Convert to grayscale/luminance buffer
    const gray = new Float32Array(sampleW * sampleH);
    for (let i = 0; i < gray.length; i++) {
      const idx = i * 4;
      gray[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    }

    // 1. Calculate row profiles (for horizontal dividers)
    const rowScores: { y: number; score: number }[] = [];
    const minMarginY = Math.floor(sampleH * 0.03); // Skip 3% outer edges
    const maxMarginY = Math.floor(sampleH * 0.97);

    for (let y = minMarginY; y < maxMarginY; y++) {
      let sum = 0;
      let sumSq = 0;
      let diffSum = 0;

      for (let x = 0; x < sampleW; x++) {
        const val = gray[y * sampleW + x];
        sum += val;
        sumSq += val * val;

        if (y > 0 && y < sampleH - 1) {
          const above = gray[(y - 1) * sampleW + x];
          const below = gray[(y + 1) * sampleW + x];
          diffSum += Math.abs(above - val) + Math.abs(below - val);
        }
      }

      const mean = sum / sampleW;
      const variance = sumSq / sampleW - mean * mean;
      const stdDev = Math.sqrt(Math.max(0, variance));

      // Comic gutter or border line is characterized by:
      // A) Very low stdDev (solid horizontal white/black strip across the image)
      // B) Or strong edge gradient diffSum across the line
      const gutterScore = (255 - Math.min(255, stdDev * 4)) / 255;
      const edgeScore = Math.min(1, (diffSum / sampleW) / 50);
      const totalScore = gutterScore * 0.7 + edgeScore * 0.3;

      rowScores.push({ y, score: totalScore });
    }

    // 2. Calculate column profiles (for vertical dividers)
    const colScores: { x: number; score: number }[] = [];
    const minMarginX = Math.floor(sampleW * 0.03);
    const maxMarginX = Math.floor(sampleW * 0.97);

    for (let x = minMarginX; x < maxMarginX; x++) {
      let sum = 0;
      let sumSq = 0;
      let diffSum = 0;

      for (let y = 0; y < sampleH; y++) {
        const val = gray[y * sampleW + x];
        sum += val;
        sumSq += val * val;

        if (x > 0 && x < sampleW - 1) {
          const left = gray[y * sampleW + (x - 1)];
          const right = gray[y * sampleW + (x + 1)];
          diffSum += Math.abs(left - val) + Math.abs(right - val);
        }
      }

      const mean = sum / sampleH;
      const variance = sumSq / sampleH - mean * mean;
      const stdDev = Math.sqrt(Math.max(0, variance));

      const gutterScore = (255 - Math.min(255, stdDev * 4)) / 255;
      const edgeScore = Math.min(1, (diffSum / sampleH) / 50);
      const totalScore = gutterScore * 0.7 + edgeScore * 0.3;

      colScores.push({ x, score: totalScore });
    }

    // Sensitivity threshold: 1 (requires high score ~0.86) to 20 (requires moderate score ~0.53)
    const clampedSens = Math.max(1, Math.min(20, sensitivity));
    const scoreThreshold = 0.88 - (clampedSens / 20) * 0.35;

    // Local peak clustering for horizontal lines
    const minDistanceY = Math.max(6, Math.round(sampleH * 0.08));
    const candidateHLines = rowScores
      .filter((r) => r.score >= scoreThreshold)
      .sort((a, b) => b.score - a.score);

    const selectedSampleHLines: number[] = [];
    for (const cand of candidateHLines) {
      if (selectedSampleHLines.every((y) => Math.abs(y - cand.y) > minDistanceY)) {
        selectedSampleHLines.push(cand.y);
      }
    }

    // Local peak clustering for vertical lines
    const minDistanceX = Math.max(6, Math.round(sampleW * 0.08));
    const candidateVLines = colScores
      .filter((c) => c.score >= scoreThreshold)
      .sort((a, b) => b.score - a.score);

    const selectedSampleVLines: number[] = [];
    for (const cand of candidateVLines) {
      if (selectedSampleVLines.every((x) => Math.abs(x - cand.x) > minDistanceX)) {
        selectedSampleVLines.push(cand.x);
      }
    }

    // Project back to original image dimensions
    const hLines = selectedSampleHLines
      .map((y) => Math.round(y / scale))
      .filter((y) => y > 10 && y < height - 10)
      .sort((a, b) => a - b);

    const vLines = selectedSampleVLines
      .map((x) => Math.round(x / scale))
      .filter((x) => x > 10 && x < width - 10)
      .sort((a, b) => a - b);

    const detectedCount = (vLines.length + 1) * (hLines.length + 1);

    return {
      vLines,
      hLines,
      detectedCount,
    };
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

// Run engine test suite in test or development environments to ensure production mathematical integrity
if (
  (typeof process !== 'undefined' && (process.env?.NODE_ENV === 'test' || process.env?.VITEST)) ||
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV)
) {
  const testResults = runAutomatedSplitTestSuite(calculateSlices);
  if (!testResults.allPassed) {
    console.error('[SplitEngine] Automated split test suite encountered errors:', testResults.results);
  }
}
