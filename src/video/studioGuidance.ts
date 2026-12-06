import { StudioInspectorTabId } from './studioTabs';

export interface StudioStepStatus {
  id: 'media' | 'vibe' | 'audio_export';
  stepNumber: 1 | 2 | 3;
  title: string;
  hint: string;
  completed: boolean;
  tabTarget: StudioInspectorTabId;
}

export interface StudioReadinessInput {
  slideCount: number;
  hasLookOrPreset: boolean;
  hasAudio: boolean;
  hasExported: boolean;
}

/**
 * Computes progressive 3-step guidance readiness and completion percent
 * inside Motion Video Studio.
 */
export function computeStudioStepReadiness(input: StudioReadinessInput): {
  steps: StudioStepStatus[];
  completionPercent: number;
} {
  const step1Done = input.slideCount > 0;
  const step2Done = step1Done && input.hasLookOrPreset;
  const step3Done = step1Done && (input.hasAudio || input.hasExported);

  const steps: StudioStepStatus[] = [
    {
      id: 'media',
      stepNumber: 1,
      title: 'Add Photos',
      hint: 'Upload or load 3-slide demo',
      completed: step1Done,
      tabTarget: 'motion',
    },
    {
      id: 'vibe',
      stepNumber: 2,
      title: 'Pick Vibe & Hooks',
      hint: 'Auto-Build 6 Reels or Look + FX',
      completed: step2Done,
      tabTarget: 'look',
    },
    {
      id: 'audio_export',
      stepNumber: 3,
      title: 'Audio & Export',
      hint: 'Sync beats & export MP4',
      completed: step3Done,
      tabTarget: 'audio',
    },
  ];

  const completedCount = steps.filter((s) => s.completed).length;
  return {
    steps,
    completionPercent: Math.round((completedCount / steps.length) * 100),
  };
}
