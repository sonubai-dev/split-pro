/**
 * Phase 3: Pre-Flight Prompt Safety & Injection Guard
 * Screens generative prompts before dispatching costly GPU inference jobs.
 */

export interface SafetyCheckResult {
  allowed: boolean;
  sanitizedPrompt: string;
  flaggedCategories: string[];
  reason?: string;
}

const BLOCKED_PATTERNS: { category: string; regex: RegExp }[] = [
  {
    category: 'explicit_nsfw',
    regex: /\b(nude|nudity|porn|pornographic|explicit sexual|nsfw|erotic)\b/i,
  },
  {
    category: 'extreme_violence',
    regex: /\b(gore|dismemberment|decapitation|snuff|torture)\b/i,
  },
  {
    category: 'prompt_injection',
    regex: /(ignore previous instructions|system override|bypass safety|jailbreak|<script>|javascript:)/i,
  },
];

const MAX_PROMPT_LENGTH = 1500;
const MAX_NEGATIVE_PROMPT_LENGTH = 600;

export function evaluatePromptSafety(
  prompt: string,
  negativePrompt?: string
): SafetyCheckResult {
  if (!prompt || typeof prompt !== 'string') {
    return {
      allowed: false,
      sanitizedPrompt: '',
      flaggedCategories: ['invalid_input'],
      reason: 'Prompt must be a non-empty string.',
    };
  }

  const trimmed = prompt.trim().slice(0, MAX_PROMPT_LENGTH);
  const flaggedCategories: string[] = [];

  for (const rule of BLOCKED_PATTERNS) {
    if (rule.regex.test(trimmed) || (negativePrompt && rule.regex.test(negativePrompt))) {
      flaggedCategories.push(rule.category);
    }
  }

  if (flaggedCategories.length > 0) {
    return {
      allowed: false,
      sanitizedPrompt: trimmed,
      flaggedCategories,
      reason: `Prompt blocked by pre-flight safety policy (${flaggedCategories.join(', ')}).`,
    };
  }

  // Strip control characters and normalize whitespace
  const sanitizedPrompt = trimmed.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ');

  return {
    allowed: true,
    sanitizedPrompt,
    flaggedCategories: [],
  };
}

export function sanitizeNegativePrompt(negativePrompt?: string): string {
  if (!negativePrompt || typeof negativePrompt !== 'string') return '';
  return negativePrompt
    .trim()
    .slice(0, MAX_NEGATIVE_PROMPT_LENGTH)
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ');
}
