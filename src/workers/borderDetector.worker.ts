export interface DetectBordersMessage {
  id: string;
  imageData: ImageData;
  sensitivity: number;
}

export interface DetectBordersResult {
  id: string;
  vLines: number[];
  hLines: number[];
  detectedCount: number;
  suggestedRows?: number;
  suggestedCols?: number;
  confidence?: number;
  error?: string;
}

function medianOf(arr: Float32Array | number[]): number {
  const copy = Array.from(arr).sort((a, b) => a - b);
  if (copy.length === 0) return 0;
  const mid = Math.floor(copy.length / 2);
  return copy.length % 2 === 0 ? (copy[mid - 1] + copy[mid]) / 2 : copy[mid];
}

/**
 * Evaluates how strongly a 1D seam-energy profile matches a regular k-part grid (k in 1..6).
 * Handles both solid gutters (white/black gaps) and zero-gap color-contrast borders
 * (such as alternating dark-green / white carousel slides).
 */
function findBestRegularSplit(
  edgeScore: Float32Array,
  gutterScore: Float32Array,
  size: number,
  maxParts: number = 6
): { parts: number; lines: number[]; confidence: number } {
  const margin = Math.max(4, Math.floor(size * 0.04));
  const innerEdge: number[] = [];
  for (let i = margin; i < size - margin; i++) {
    innerEdge.push(edgeScore[i]);
  }
  const medEdge = Math.max(0.01, medianOf(innerEdge));

  let bestParts = 1;
  let bestScore = 0;
  let bestLines: number[] = [];

  for (let k = 2; k <= maxParts; k++) {
    const tol = Math.max(4, Math.floor(size * 0.032));
    let sumPeakRatio = 0;
    let strongCount = 0;
    const candidateLines: number[] = [];

    for (let s = 1; s < k; s++) {
      const expected = Math.round((s * size) / k);
      const start = Math.max(margin, expected - tol);
      const end = Math.min(size - margin - 1, expected + tol);

      let localBestIdx = expected;
      let localBestVal = -1;
      let localBestEdge = 0;
      let localBestGutter = 0;

      for (let idx = start; idx <= end; idx++) {
        // Combine normalized step-edge jump with gutter uniformity
        const eNorm = edgeScore[idx] / medEdge;
        const gVal = gutterScore[idx];
        const combined = eNorm * 0.72 + gVal * 4.5 * 0.28;
        if (combined > localBestVal) {
          localBestVal = combined;
          localBestIdx = idx;
          localBestEdge = eNorm;
          localBestGutter = gVal;
        }
      }

      // Check local contrast vs neighboring region just outside the seam
      const nbStart = Math.max(margin, localBestIdx - tol * 2);
      const nbEnd = Math.min(size - margin - 1, localBestIdx + tol * 2);
      let nbSum = 0;
      let nbCnt = 0;
      for (let j = nbStart; j <= nbEnd; j++) {
        if (Math.abs(j - localBestIdx) > 3) {
          nbSum += edgeScore[j];
          nbCnt++;
        }
      }
      const localBg = nbCnt > 0 ? Math.max(0.01, nbSum / nbCnt) : medEdge;
      const localContrast = edgeScore[localBestIdx] / localBg;

      const isStrongSeam =
        localContrast >= 1.55 || localBestEdge >= 1.75 || localBestGutter >= 0.72;
      if (isStrongSeam) strongCount++;

      sumPeakRatio += Math.max(localContrast, localBestEdge) + localBestGutter * 1.4;
      candidateLines.push(localBestIdx);
    }

    // Penalize splits where not every seam is actually strong
    if (strongCount === k - 1) {
      const avgStrength = sumPeakRatio / (k - 1);
      // Slight parsimony bias so 2×3 isn't falsely over-split into 4×6
      const score = avgStrength * (1 - (k - 2) * 0.045);
      if (score > bestScore && score >= 1.7) {
        bestScore = score;
        bestParts = k;
        bestLines = candidateLines;
      }
    }
  }

  return {
    parts: bestParts,
    lines: bestLines,
    confidence: Math.min(1, bestScore / 4),
  };
}

self.onmessage = function (e: MessageEvent<DetectBordersMessage>) {
  try {
    const { id, imageData, sensitivity } = e.data;
    const { width, height, data } = imageData;

    if (!width || !height || width < 16 || height < 16) {
      self.postMessage({ id, vLines: [], hLines: [], detectedCount: 0 });
      return;
    }

    // 1. Compute per-row & per-column adjacent RGB step-edge energy + uniformity (gutter) score
    const rowEdge = new Float32Array(height);
    const rowGutter = new Float32Array(height);
    const colEdge = new Float32Array(width);
    const colGutter = new Float32Array(width);

    // Row profiles (horizontal cut lines)
    for (let y = 1; y < height - 1; y++) {
      let diffSum = 0;
      let jumpCount = 0;
      let lumSum = 0;
      let lumSqSum = 0;
      const rowOffset = y * width * 4;
      const prevOffset = (y - 1) * width * 4;

      for (let x = 0; x < width; x++) {
        const i = rowOffset + x * 4;
        const p = prevOffset + x * 4;
        const dr = Math.abs(data[i] - data[p]);
        const dg = Math.abs(data[i + 1] - data[p + 1]);
        const db = Math.abs(data[i + 2] - data[p + 2]);
        const d = (dr + dg + db) / 3;
        diffSum += d;
        if (d > 22) jumpCount++;

        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        lumSum += lum;
        lumSqSum += lum * lum;
      }

      const meanDiff = diffSum / width;
      const jumpFrac = jumpCount / width;
      rowEdge[y] = meanDiff * (0.45 + jumpFrac * 1.4);

      const meanLum = lumSum / width;
      const variance = Math.max(0, lumSqSum / width - meanLum * meanLum);
      const stdDev = Math.sqrt(variance);
      // True gutter is extremely uniform (solid white, black, or gray bar)
      rowGutter[y] = stdDev < 18 ? Math.max(0, 1 - stdDev / 18) : 0;
    }

    // Column profiles (vertical cut lines)
    for (let x = 1; x < width - 1; x++) {
      let diffSum = 0;
      let jumpCount = 0;
      let lumSum = 0;
      let lumSqSum = 0;

      for (let y = 0; y < height; y++) {
        const i = (y * width + x) * 4;
        const p = (y * width + (x - 1)) * 4;
        const dr = Math.abs(data[i] - data[p]);
        const dg = Math.abs(data[i + 1] - data[p + 1]);
        const db = Math.abs(data[i + 2] - data[p + 2]);
        const d = (dr + dg + db) / 3;
        diffSum += d;
        if (d > 22) jumpCount++;

        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        lumSum += lum;
        lumSqSum += lum * lum;
      }

      const meanDiff = diffSum / height;
      const jumpFrac = jumpCount / height;
      colEdge[x] = meanDiff * (0.45 + jumpFrac * 1.4);

      const meanLum = lumSum / height;
      const variance = Math.max(0, lumSqSum / height - meanLum * meanLum);
      const stdDev = Math.sqrt(variance);
      colGutter[x] = stdDev < 18 ? Math.max(0, 1 - stdDev / 18) : 0;
    }

    // 2. Smooth 3-tap box filter on edge profiles to handle 1-2px anti-aliased borders
    const smoothRow = new Float32Array(height);
    const smoothCol = new Float32Array(width);
    for (let y = 1; y < height - 1; y++) {
      smoothRow[y] = (rowEdge[y - 1] + rowEdge[y] * 2 + rowEdge[y + 1]) / 4;
    }
    for (let x = 1; x < width - 1; x++) {
      smoothCol[x] = (colEdge[x - 1] + colEdge[x] * 2 + colEdge[x + 1]) / 4;
    }

    // 3. Find best regular grid (rows x cols, 1..6 each)
    const maxParts = sensitivity >= 15 ? 6 : 5;
    const hBest = findBestRegularSplit(smoothRow, rowGutter, height, maxParts);
    const vBest = findBestRegularSplit(smoothCol, colGutter, width, maxParts);

    const hLines = hBest.lines.sort((a, b) => a - b);
    const vLines = vBest.lines.sort((a, b) => a - b);
    const detectedCount = (vLines.length + 1) * (hLines.length + 1);

    const result: DetectBordersResult = {
      id,
      vLines,
      hLines,
      detectedCount,
      suggestedRows: hBest.parts,
      suggestedCols: vBest.parts,
      confidence: Number(((hBest.confidence + vBest.confidence) / 2).toFixed(2)),
    };

    self.postMessage(result);
  } catch (err: any) {
    self.postMessage({
      id: e.data?.id,
      vLines: [],
      hLines: [],
      detectedCount: 0,
      error: err?.message || 'Unknown error during border detection',
    } as DetectBordersResult);
  }
};
