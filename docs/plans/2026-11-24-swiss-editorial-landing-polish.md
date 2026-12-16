# Plan: Swiss Editorial Precision Landing Page Polish

## Goals
1. **Color Template Standardization (Swiss Editorial Precision):**
   - **Light Mode:** Canvas `#FAFAFA` (Pure Snow Chalk), Cards `#FFFFFF`, Borders `border-zinc-200`.
   - **Dark Mode:** Canvas `#0A0A0A` (Pitch Black/Ink Charcoal), Cards `#141414` / `#161616`, Borders `border-zinc-800`.
   - **Primary Accent:** Electric Cyan (`#0284C7` / `#0EA5E9`) paired with crisp monochrome high-contrast buttons (`bg-neutral-900 text-white dark:bg-white dark:text-neutral-900` or vivid Electric Cyan).
   - **Fix Color Clashes:**
     - Replace `violet-600` in `ErrorBoundary.tsx` with Swiss Cyan/Neutral.
     - Replace isolated `pink` badge in `LandingPage.tsx` with clean Swiss badge styling.
2. **Current Modal Gate (P1 Choice):**
   - Preserve the strict Auth Modal Gate for studio navigation (`onOpenSlicer`, `onOpenVideoStudio`) when unauthenticated.
3. **Landing Page Spacing & Mobile Layout Polish (P2 Choice):**
   - Clean up spacing between sections, container max-widths, and padding.
   - Fix mobile wrapping on the 3-Step Stepper bar in `RealisticAiPipelineHero`.
   - Polish typography hierarchy and metadata badges.

## Proposed Changes
1. `split-pro/src/components/LandingPage.tsx`:
   - Apply Swiss Editorial color classes (`bg-[#FAFAFA] dark:bg-[#0A0A0A]`, cards `bg-white dark:bg-[#141414]`, borders `border-zinc-200 dark:border-zinc-800`).
   - Standardize button hierarchy (Primary High-Contrast CTA + Secondary Architectural Glass).
   - Replace pink badge with monochromatic/electric cyan badge.
   - Refine typography tracking and contrast.
2. `split-pro/src/components/RealisticAiPipelineHero.tsx`:
   - Update cards to `#141414` / `#18181B` surface and `#0284C7` (Electric Cyan) / `#0EA5E9` accents for cut lines and badges.
   - Improve mobile responsiveness on the stepper bar (stack nicely or scroll without breaking layout).
3. `split-pro/src/components/ErrorBoundary.tsx`:
   - Replace `violet-600` with `neutral-900 dark:bg-white dark:text-neutral-900` or `#0284C7`.
4. `split-pro/src/index.css`:
   - Update background tokens to align with Swiss Editorial Precision (`#FAFAFA` light, `#0A0A0A` dark).

## Verification
- Verify `tsc --noEmit` exits with 0.
- Verify in browser via headless subagent:
  - Check Light and Dark mode rendering.
  - Check Mobile viewport (375px) and Desktop viewport (1280px).
  - Verify Auth modal gate triggers properly on studio launch buttons.
