/**
 * Safely extracts the first video frame as a PNG File for downstream slicing.
 * Returns null without throwing if the URL is invalid, revoked, or unsupported (e.g. Node).
 */
export async function extractPosterFrameSafe(videoUrl: string): Promise<File | null> {
  if (!videoUrl || typeof document === 'undefined') {
    return null;
  }

  try {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = videoUrl;

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Video load timed out')), 8000);
      video.onloadeddata = () => {
        clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('Video load failed'));
      };
      video.load();
    });

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!blob) return null;

    return new File([blob], 'ai_generated_frame.png', { type: 'image/png' });
  } catch {
    return null;
  }
}
