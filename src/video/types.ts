export type VideoAspectRatio = '9:16' | '1:1' | '16:9';
export type VideoResolution = '720p' | '1080p';
export type VideoFps = 24 | 30;
export type SlideMotion =
  | 'none'
  | 'zoom_in'
  | 'zoom_out'
  | 'pan_left'
  | 'pan_right'
  | 'pan_up'
  | 'pan_down'
  | 'push_in'
  | 'push_back'
  | 'slide_left'
  | 'slide_right'
  | 'parallax_left'
  | 'parallax_right'
  | 'handheld_walk_in'
  | 'handheld_walk_back'
  | 'handheld_pan_left'
  | 'handheld_pan_right'
  | 'handheld_float'
  | 'orbit_left'
  | 'orbit_right'
  | 'crash_zoom_in'
  | 'random';
export type VisualEffectType =
  | 'none'
  | 'water_shimmer'
  | 'fire_embers'
  | 'sunbeam_sweep'
  | 'film_grain';
export type ColorGradeType =
  | 'none'
  | 'crisp_luxury'
  | 'golden_hour'
  | 'twilight'
  | 'noir_cinema';
export type HookAnimationType = 'pop' | 'slide_up' | 'glass_pill';
export type VideoTransition = 'none' | 'fade' | 'slide' | 'zoom' | 'wipe';
export type VideoEasing = 'linear' | 'ease-in-out';
export type VideoFitMode = 'cover' | 'contain';
export type CaptionPosition = 'top' | 'bottom';
export type CaptionSize = 'small' | 'medium' | 'large';

export interface ViralHookConfig {
  text: string;
  animation: HookAnimationType;
  position?: 'top' | 'center';
}

export interface SlideCaption {
  text: string;
  position: CaptionPosition;
  size: CaptionSize;
  color: string;
}

export interface SlideItemConfig {
  id: string; // panel ID or generated ID
  panelIndex: number; // 0-indexed order
  included: boolean;
  motion: SlideMotion;
  visualEffect?: VisualEffectType;
  caption?: SlideCaption;
}

export interface AudioTrackConfig {
  file?: File;
  name?: string;
  blobUrl?: string;
  duration?: number;
  loop: boolean;
  trimToVideo: boolean;
  fadeOut: boolean;
  audioBuffer?: AudioBuffer;
  bpm?: number;
  beatTimesSec?: number[];
}

export interface VideoSettings {
  aspectRatio: VideoAspectRatio;
  resolution: VideoResolution;
  fps: VideoFps;
  durationPerSlide: number; // 1-10s (default: 3)
  slideDurationsSec?: number[]; // optional per-slide beat-synced durations
  motionDefault: SlideMotion;
  transition: VideoTransition;
  transitionDuration: number; // 0.2-1.5s (default: 0.5)
  easing: VideoEasing;
  fitMode: VideoFitMode;
  visualEffect?: VisualEffectType;
  colorGrade?: ColorGradeType;
  viralHook?: ViralHookConfig;
  beatSyncEnabled?: boolean;
  beatPulseIntensity?: number; // 0 to 1
  slides: SlideItemConfig[];
  audio?: AudioTrackConfig;
}

export interface ReelVariationPreset {
  id: string;
  name: string;
  badge: string;
  description: string;
  durationPerSlide: number;
  transition: VideoTransition;
  easing: VideoEasing;
  colorGrade: ColorGradeType;
  visualEffect: VisualEffectType;
  slideMotions: SlideMotion[];
  viralHookText?: string;
  hookAnimation?: HookAnimationType;
  useBeatSync: boolean;
  beatPulseIntensity: number;
}

export type VideoPresetName =
  | 'Instagram Reel'
  | 'Story Slideshow'
  | 'YouTube Storyboard'
  | 'Square Post';

export interface VideoDimensions {
  width: number;
  height: number;
}

export interface RenderProgress {
  percentage: number;
  currentFrame: number;
  totalFrames: number;
  stage: string;
}

export interface RenderResult {
  blob: Blob;
  filename: string;
  format: 'mp4' | 'webm';
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
}
