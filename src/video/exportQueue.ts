export type ExportJobStatus = 'queued' | 'rendering' | 'done' | 'error' | 'cancelled';

export interface ExportQueueItem {
  id: string;
  label: string;
  status: ExportJobStatus;
  percentage: number;
  stage: string;
  startedAt: number;
  etaSec?: number | null;
  sizeBytes?: number;
  filename?: string;
  blob?: Blob;
  error?: string;
}

/**
 * Computes estimated remaining render seconds from progress percentage and elapsed milliseconds.
 */
export function computeEtaSeconds(percentage: number, elapsedMs: number): number | null {
  if (percentage >= 100) return 0;
  if (percentage <= 0 || elapsedMs <= 0) return null;
  const remainingFraction = (100 - percentage) / percentage;
  return Math.max(0, Math.round((elapsedMs * remainingFraction) / 1000));
}

/**
 * Inserts or updates an export queue item cleanly without duplicating IDs.
 */
export function upsertExportQueueItem(
  queue: ExportQueueItem[],
  item: ExportQueueItem
): ExportQueueItem[] {
  const idx = queue.findIndex((q) => q.id === item.id);
  if (idx === -1) {
    return [item, ...queue].slice(0, 10);
  }
  const copy = [...queue];
  copy[idx] = { ...copy[idx], ...item };
  return copy;
}
