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
 * Estimates the dominant background color by sampling the 4 outer corners of the image.
 * Works great for solid black, white, or dark-colored icon/storyboard sheets.
 */
function sampleCornerBackground(
  data: Uint8ClampedArray,
  width: number,
  height: number
): { r: number; g: number; b: number; isUniform: boolean } {
  const patch = Math.max(2, Math.min(8, Math.floor(Math.min(width, height) * 0.03)));
  const coords: Array<[number, number]> = [
    [1, 1],
    [width - patch - 1, 1],
    [1, height - patch - 1],
    [width - patch - 1, height - patch - 1],
  ];
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  for (const [cx, cy] of coords) {
    for (let dy = 0; dy < patch; dy++) {
      for (let dx = 0; dx < patch; dx++) {
        const x = Math.max(0, Math.min(width - 1, cx + dx));
        const y = Math.max(0, Math.min(height - 1, cy + dy));
        const i = (y * width + x) * 4;
        rs.push(data[i]);
        gs.push(data[i + 1]);
        bs.push(data[i + 2]);
      }
    }
  }

  const mr = medianOf(rs);
  const mg = medianOf(gs);
  const mb = medianOf(bs);

  let outlierCount = 0;
  for (let k = 0; k < rs.length; k++) {
    const dist = Math.abs(rs[k] - mr) + Math.abs(gs[k] - mg) + Math.abs(bs[k] - mb);
    if (dist > 45) outlierCount++;
  }

  return {
    r: mr,
    g: mg,
    b: mb,
    isUniform: outlierCount / Math.max(1, rs.length) < 0.28,
  };
}

/**
 * Detector A: Empty-Corridor / Solid-Gutter Regular Grid Detector.
 * Handles isolated icons on black/white backgrounds (e.g. 2x3 Silver Icon Grid 1536x1024),
 * manga pages, and Midjourney/ChatGPT sheets with clean gutters.
 */
function findBestCorridorSplit(
  activity: Float32Array,
  size: number,
  maxParts: number = 6
): { parts: number; lines: number[]; confidence: number } {
  const margin = Math.max(3, Math.floor(size * 0.03));
  let maxAct = 0;
  for (let i = margin; i < size - margin; i++) {
    if (activity[i] > maxAct) maxAct = activity[i];
  }
  if (maxAct < 0.025) {
    return { parts: 1, lines: [], confidence: 0 };
  }

  let bestParts = 1;
  let bestScore = 0;
  let bestLines: number[] = [];

  for (let k = 2; k <= maxParts; k++) {
    const tol = Math.max(5, Math.floor(size * 0.065));
    const lines: number[] = [];
    let allSeamsClean = true;
    let totalContrast = 0;

    for (let s = 1; s < k; s++) {
      const expected = Math.round((s * size) / k);
      const start = Math.max(margin, expected - tol);
      const end = Math.min(size - margin - 1, expected + tol);

      // Find the widest/cleanest minimum-activity trough around expected seam
      let bestIdx = expected;
      let minVal = Infinity;
      for (let i = start; i <= end; i++) {
        // 3-tap average prefers center of an empty corridor
        const avg = (activity[Math.max(0, i - 1)] + activity[i] * 2 + activity[Math.min(size - 1, i + 1)]) / 4;
        if (avg < minVal) {
          minVal = avg;
          bestIdx = i;
        }
      }

      if (minVal > maxAct * 0.22 && minVal > 0.03) {
        allSeamsClean = false;
        break;
      }

      lines.push(bestIdx);
      const cleanliness = 1 - Math.min(1, minVal / Math.max(0.02, maxAct));
      totalContrast += cleanliness;
    }

    if (!allSeamsClean) continue;

    // Verify every band between seams actually contains foreground content (not blank space!)
    const bounds = [0, ...lines, size];
    let allBandsHaveContent = true;
    let minBandPeak = Infinity;
    for (let b = 0; b < bounds.length - 1; b++) {
      const bs = bounds[b];
      const be = bounds[b + 1];
      let bandMax = 0;
      for (let i = bs; i < be; i++) {
        if (activity[i] > bandMax) bandMax = activity[i];
      }
      if (bandMax < maxAct * 0.22) {
        allBandsHaveContent = false;
        break;
      }
      if (bandMax < minBandPeak) minBandPeak = bandMax;
    }

    if (!allBandsHaveContent) continue;

    const avgClean = totalContrast / (k - 1);
    const balance = Math.min(1, minBandPeak / Math.max(0.01, maxAct));
    // Mild parsimony penalty so empty space inside a 2-row icon sheet isn't over-split to 3 or 4 rows
    const score = (avgClean * 0.72 + balance * 0.28) * (1 - (k - 2) * 0.03);
    if (score > bestScore && score >= 0.72) {
      bestScore = score;
      bestParts = k;
      bestLines = lines;
    }
  }

  return {
    parts: bestParts,
    lines: bestLines,
    confidence: Math.min(1, bestScore),
  };
}

/**
 * Detector B: Zero-Gap Color-Contrast Seam Detector.
 * Handles full-bleed alternating color carousels (e.g. ZellonAI dark-green <-> white 2x3).
 */
function findBestEdgeSplit(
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
  const medEdge = Math.max(0.25, medianOf(innerEdge));

  let bestParts = 1;
  let bestScore = 0;
  let bestLines: number[] = [];

  for (let k = 2; k <= maxParts; k++) {
    const tol = Math.max(4, Math.floor(size * 0.035));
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
      const localBg = nbCnt > 0 ? Math.max(0.25, nbSum / nbCnt) : medEdge;
      const localContrast = edgeScore[localBestIdx] / localBg;

      const isStrongSeam =
        localContrast >= 1.65 || localBestEdge >= 1.85 || localBestGutter >= 0.78;
      if (isStrongSeam) strongCount++;

      sumPeakRatio += Math.max(localContrast, localBestEdge) + localBestGutter * 1.4;
      candidateLines.push(localBestIdx);
    }

    if (strongCount === k - 1) {
      const avgStrength = sumPeakRatio / (k - 1);
      const score = avgStrength * (1 - (k - 2) * 0.05);
      if (score > bestScore && score >= 1.8) {
        bestScore = score;
        bestParts = k;
        bestLines = candidateLines;
      }
    }
  }

  return {
    parts: bestParts,
    lines: bestLines,
    confidence: Math.min(0.95, bestScore / 4.2),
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

    const bg = sampleCornerBackground(data, width, height);
    const rowActivity = new Float32Array(height);
    const colActivity = new Float32Array(width);
    const rowEdge = new Float32Array(height);
    const rowGutter = new Float32Array(height);
    const colEdge = new Float32Array(width);
    const colGutter = new Float32Array(width);

    // Row profiles (horizontal splits)
    for (let y = 1; y < height - 1; y++) {
      let diffSum = 0;
      let jumpCount = 0;
      let activeCount = 0;
      let lumSum = 0;
      let lumSqSum = 0;
      const rowOffset = y * width * 4;
      const prevOffset = (y - 1) * width * 4;

      for (let x = 0; x < width; x++) {
        const i = rowOffset + x * 4;
        const p = prevOffset + x * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        const bgDist = Math.abs(r - bg.r) + Math.abs(g - bg.g) + Math.abs(b - bg.b);
        if (bgDist > 38) activeCount++;

        const d =
          (Math.abs(r - data[p]) +
            Math.abs(g - data[p + 1]) +
            Math.abs(b - data[p + 2])) /
          3;
        diffSum += d;
        if (d > 22) jumpCount++;

        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        lumSum += lum;
        lumSqSum += lum * lum;
      }

      rowActivity[y] = activeCount / width;
      rowEdge[y] = (diffSum / width) * (0.45 + (jumpCount / width) * 1.4);

      const meanLum = lumSum / width;
      const stdDev = Math.sqrt(Math.max(0, lumSqSum / width - meanLum * meanLum));
      rowGutter[y] = stdDev < 18 ? Math.max(0, 1 - stdDev / 18) : 0;
    }

    // Column profiles (vertical splits)
    for (let x = 1; x < width - 1; x++) {
      let diffSum = 0;
      let jumpCount = 0;
      let activeCount = 0;
      let lumSum = 0;
      let lumSqSum = 0;

      for (let y = 0; y < height; y++) {
        const i = (y * width + x) * 4;
        const p = (y * width + (x - 1)) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        const bgDist = Math.abs(r - bg.r) + Math.abs(g - bg.g) + Math.abs(b - bg.b);
        if (bgDist > 38) activeCount++;

        const d =
          (Math.abs(r - data[p]) +
            Math.abs(g - data[p + 1]) +
            Math.abs(b - data[p + 2])) /
          3;
        diffSum += d;
        if (d > 22) jumpCount++;

        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        lumSum += lum;
        lumSqSum += lum * lum;
      }

      colActivity[x] = activeCount / height;
      colEdge[x] = (diffSum / height) * (0.45 + (jumpCount / height) * 1.4);

      const meanLum = lumSum / height;
      const stdDev = Math.sqrt(Math.max(0, lumSqSum / height - meanLum * meanLum));
      colGutter[x] = stdDev < 18 ? Math.max(0, 1 - stdDev / 18) : 0;
    }

    const smoothRow = new Float32Array(height);
    const smoothCol = new Float32Array(width);
    for (let y = 1; y < height - 1; y++) {
      smoothRow[y] = (rowEdge[y - 1] + rowEdge[y] * 2 + rowEdge[y + 1]) / 4;
    }
    for (let x = 1; x < width - 1; x++) {
      smoothCol[x] = (colEdge[x - 1] + colEdge[x] * 2 + colEdge[x + 1]) / 4;
    }

    const maxParts = sensitivity >= 15 ? 6 : 5;

    // Run both detectors independently on each axis
    const hCorridor = bg.isUniform
      ? findBestCorridorSplit(rowActivity, height, maxParts)
      : { parts: 1, lines: [], confidence: 0 };
    const vCorridor = bg.isUniform
      ? findBestCorridorSplit(colActivity, width, maxParts)
      : { parts: 1, lines: [], confidence: 0 };

    const hEdge = findBestEdgeSplit(smoothRow, rowGutter, height, maxParts);
    const vEdge = findBestEdgeSplit(smoothCol, colGutter, width, maxParts);

    // Prefer Corridor detector when background is uniform and empty gaps are unmistakable
    const hBest =
      hCorridor.parts > 1 && hCorridor.confidence >= 0.72
        ? hCorridor
        : hEdge;
    const vBest =
      vCorridor.parts > 1 && vCorridor.confidence >= 0.72
        ? vCorridor
        : vEdge;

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
