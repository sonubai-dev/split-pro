export type GenerationMode = 'text-to-video' | 'image-to-video' | 'video-to-video';

export type AiModelChoice =
  | 'wan-2.1-ultra'
  | 'kling-pro-v1.5'
  | 'sora-cinema-turbo'
  | 'rendy-flow-fast';

export type CameraMotionType =
  | 'pan_left'
  | 'pan_right'
  | 'tilt_up'
  | 'tilt_down'
  | 'zoom_in'
  | 'zoom_out'
  | 'dolly_in'
  | 'dolly_out'
  | 'roll_cw'
  | 'roll_ccw'
  | 'orbit_360'
  | 'custom';

export type CameraMotionCurve = 'linear' | 'ease-in-out' | 'explosive' | 'slow-mo';

export interface CameraMotionConfig {
  type: CameraMotionType;
  speed: number; // 0.1 to 2.0
  intensity: number; // 0.1 to 2.0
  curve: CameraMotionCurve;
}

export type AspectRatio = '16:9' | '9:16' | '1:1' | '21:9' | '4:5';
export type VideoResolution = '720p' | '1080p' | '4k';
export type VideoFps = 24 | 30 | 60;
export type VideoDuration = 5 | 10;

export interface GenerationParams {
  prompt: string;
  negativePrompt?: string;
  mode: GenerationMode;
  model: AiModelChoice;
  aspectRatio: AspectRatio;
  durationSec: VideoDuration;
  fps: VideoFps;
  resolution: VideoResolution;
  seed: number;
  cameraMotion: CameraMotionConfig;
  stylePreset?: string;
  referenceImageUrl?: string;
  referenceImageFile?: File;
  motionStrength?: number; // 0.0 to 1.0 (for img2video)
}

export type JobStatus =
  | 'queued'
  | 'initializing'
  | 'sampling'
  | 'upscaling'
  | 'encoding'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface GenerationJob {
  id: string;
  status: JobStatus;
  progress: number; // 0 to 100
  stepDescription: string;
  currentStep: number;
  totalSteps: number;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  params: GenerationParams;
  previewThumbnailUrl?: string;
  outputVideoUrl?: string;
  creditCost: number;
  queuePosition?: number;
  error?: string;
}

export interface PresignedUploadResult {
  uploadUrl: string;
  fileKey: string;
  publicUrl: string;
  headers?: Record<string, string>;
}
