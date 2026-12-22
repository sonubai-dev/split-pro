# VistaroAI UI/UX & User-Flow 10-Point Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline task-by-task TDD) or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement all 10 senior UI/UX & user-flow improvements across routing, Slicer-to-Motion handoff, zero-friction onboarding, social safe zones, Undo/Redo + draft persistence, drag-and-drop beat filmstrip, before/after comparison, responsive mobile layout, non-blocking export queue, and guided 3-step workflow.

**Architecture:** Extract pure, framework-agnostic TypeScript logic (hash routing, handoff inference, demo storyboard conversion, safe-zone math, undo/redo reducers, draft serialization, timeline math, export queue ETA/reducers, step-readiness helpers) into `src/lib/` and `src/video/` so every task has deterministic Node-runnable TDD unit tests in `scripts/runTests.ts`, wired cleanly into React components (`App.tsx`, `EditorWorkspace.tsx`, `PanelResults.tsx`, `ImageCanvas.tsx`, `MotionVideoStudio.tsx`, `KeyboardShortcutsModal.tsx`). Keep existing `VideoDrawer` + `workspaceBridgeRef` Agent hooks intact for backward compatibility.

**Tech Stack:** React 19, TypeScript 5.8 (`tsc --noEmit`), Vite 6, Tailwind CSS v4, Lucide icons, HTML5 Canvas 2D / WebCodecs + `mp4-muxer`, `tsx scripts/runTests.ts`.

## Global Constraints

- Commands on Windows PowerShell 5.1 must use `npm.cmd` / `npx.cmd` and `;` separators (not `&&`).
- No new npm dependencies required; zero API keys or external video models introduced.
- Keep `VideoDrawer` and `workspaceBridgeRef` methods in `EditorWorkspace.tsx` compatible with `src/agent/tools.ts`.
- Verification gate after every task: `npm.cmd run lint` (`tsc --noEmit`), `npm.cmd test` (`tsx scripts/runTests.ts`), and final `npm.cmd run build` + live Playwright/browser verification on `http://localhost:3000/`.

## Review Focus

- **Hash URL preservation & auth guard:** Navigating directly to `#/video` or `#/slicer`, hitting browser Back/Forward, or using query parameters (`#/slicer?preset=carousel`) must not bypass `requireAuth` (`suspended` account block) and must default malformed hashes to `'home'`.
- **Blob URL lifecycle & handoff unmount:** Navigating from Slicer to Motion Video Studio unmounts `EditorWorkspace`; panel blobs passed via `App.tsx` state must survive the unmount without calling `URL.revokeObjectURL` prematurely.
- **Safe-zone preview isolation:** Social Safe-Zone overlays for IG Reels / TikTok / YT Shorts must render strictly as HTML/CSS overlays over the preview viewport so they are NEVER burned into rendered MP4/WebM frames.
- **Keyboard shortcuts inside text inputs:** Pressing `Space`, `ArrowLeft`, `ArrowRight`, or `Delete` while focused inside `<input>`, `<textarea>`, or `<select>` must type normally instead of scrubbing or deleting slides.
- **Draft persistence storage safety:** Corrupted JSON in `localStorage`/`IndexedDB` or quota errors must fail silently and fall back cleanly to an empty studio without crashing `MotionVideoStudio`.

---

### Task 1: URL-Synced Hash Routing & Deep-Linking

**Files:**
- Create: `src/lib/viewRouter.ts`
- Modify: `src/App.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Produces: `AppView`, `parseViewFromHash(hash: string): AppView`, `viewToHash(view: AppView): string`, `parsePresetFromHash(hash: string): string | null`

- [ ] **Step 1: Write failing Test 28 in `scripts/runTests.ts`**
  Assert `parseViewFromHash('') === 'home'`, `parseViewFromHash('#/slicer') === 'slicer'`, `parseViewFromHash('#/video') === 'video'`, `parseViewFromHash('#/slicer?preset=carousel') === 'slicer'`, `parseViewFromHash('#/unknown') === 'home'`, `viewToHash('video') === '#/video'`, `parsePresetFromHash('#/slicer?preset=carousel') === 'carousel'`.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
  Expected: FAIL (`Cannot find module '../src/lib/viewRouter'`).
- [ ] **Step 3: Implement `src/lib/viewRouter.ts` and wire `window.location.hash` + `hashchange` in `src/App.tsx`**
- [ ] **Step 4: Run `npm.cmd run lint` and `npm.cmd test` to verify GREEN**
- [ ] **Step 5: Commit Task 1**

---

### Task 2: 1-Click "Animate in Motion Studio" Handoff

**Files:**
- Create: `src/lib/motionHandoff.ts`
- Modify: `src/App.tsx`, `src/components/EditorWorkspace.tsx`, `src/components/PanelResults.tsx`, `src/components/MotionVideoStudio.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Produces: `inferVideoAspectRatioFromPanels(panels)`, `buildHandoffSlideSpecs(panels)`
- Modifies: `EditorWorkspaceProps.onOpenMotionStudio?: (panels: PanelSlice[]) => void`, `PanelResultsProps.onOpenMotionStudio?: () => void`, `MotionVideoStudioProps.handoffNonce?: number`

- [ ] **Step 1: Write failing Test 29 in `scripts/runTests.ts`**
  Assert portrait panels (`1080x1350`, `1080x1920`) infer `'9:16'`, widescreen panels (`1920x1080`) infer `'16:9'`, square panels (`1080x1080`) infer `'1:1'`, empty defaults `'9:16'`, and `buildHandoffSlideSpecs` preserves order & alternating Rendy camera motions.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
- [ ] **Step 3: Implement `src/lib/motionHandoff.ts` and wire handoff state + 1-click button across `App.tsx`, `EditorWorkspace.tsx`, `PanelResults.tsx`, `MotionVideoStudio.tsx`**
- [ ] **Step 4: Run `npm.cmd run lint` and `npm.cmd test` to verify GREEN**
- [ ] **Step 5: Commit Task 2**

---

### Task 3: Zero-Friction Demo Storyboard in Motion Studio Empty State

**Files:**
- Create: `src/video/demoStoryboard.ts`
- Modify: `src/components/MotionVideoStudio.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Produces: `DemoSlideSpec`, `getDemoMotionStoryboardSpecs(): DemoSlideSpec[]`, `svgDataUrlToBlob(dataUrl: string): Blob`

- [ ] **Step 1: Write failing Test 30 in `scripts/runTests.ts`**
  Assert `getDemoMotionStoryboardSpecs()` returns 3 slides with `data:image/svg+xml` URLs, valid dimensions, non-empty names/captions, and `svgDataUrlToBlob` returns a `Blob` with `type: 'image/svg+xml'` and `size > 200`.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
- [ ] **Step 3: Implement `src/video/demoStoryboard.ts` and add "Load Demo Storyboard (3 Slides)" CTA inside `MotionVideoStudio.tsx` empty state**
- [ ] **Step 4: Run `npm.cmd run lint` and `npm.cmd test` to verify GREEN**
- [ ] **Step 5: Commit Task 3**

---

### Task 4: Social Safe-Zone Overlay Guides

**Files:**
- Create: `src/video/safeZones.ts`
- Modify: `src/components/MotionVideoStudio.tsx`, `src/components/ImageCanvas.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Produces: `SafeZonePlatform`, `SafeZoneMargins`, `getSafeZoneMargins(platform, aspectRatio)`, `isCaptionInUnsafeZone(position, platform, aspectRatio)`

- [ ] **Step 1: Write failing Test 31 in `scripts/runTests.ts`**
  Assert `getSafeZoneMargins('instagram_reels', '9:16')` returns bottom >= 0.25 and right >= 0.12, `isCaptionInUnsafeZone('bottom', 'tiktok', '9:16') === true`, `isCaptionInUnsafeZone('top', 'tiktok', '9:16') === false`, and `'none'` always returns `false`.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
- [ ] **Step 3: Implement `src/video/safeZones.ts` and add preview-only CSS/SVG safe-zone overlays & caption overlap warnings in `MotionVideoStudio.tsx` and toggle in `ImageCanvas.tsx`**
- [ ] **Step 4: Run `npm.cmd run lint` and `npm.cmd test` to verify GREEN**
- [ ] **Step 5: Commit Task 4**

---

### Task 5: Undo/Redo Stack & Local Draft Auto-Save in Motion Studio

**Files:**
- Create: `src/video/draftStorage.ts`, `src/hooks/useMotionHistory.ts`
- Modify: `src/components/MotionVideoStudio.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Produces: `MotionSnapshot<T>`, `HistoryStack<T>`, `createHistoryStack`, `pushHistorySnapshot`, `undoHistorySnapshot`, `redoHistorySnapshot`, `MotionDraftSnapshot`, `serializeDraftSnapshot`, `parseDraftSnapshot`, `saveMotionDraft`, `loadMotionDraft`, `clearMotionDraft`

- [ ] **Step 1: Write failing Test 32 in `scripts/runTests.ts`**
  Assert `pushHistorySnapshot` appends and clears `future`, `undoHistorySnapshot` & `redoHistorySnapshot` restore exact snapshots, and `parseDraftSnapshot` round-trips valid JSON while safely returning `null` for malformed JSON or invalid schema versions.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
- [ ] **Step 3: Implement `src/hooks/useMotionHistory.ts`, `src/video/draftStorage.ts`, and wire Undo/Redo + draft auto-save/restore banner into `MotionVideoStudio.tsx`**
- [ ] **Step 4: Run `npm.cmd run lint` and `npm.cmd test` to verify GREEN**
- [ ] **Step 5: Commit Task 5**

---

### Task 6: Drag-to-Reorder Filmstrip, Beat Markers & Keyboard Transport

**Files:**
- Create: `src/video/timelineUtils.ts`
- Modify: `src/components/MotionVideoStudio.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Produces: `reorderArrayItem<T>(items: T[], fromIndex: number, toIndex: number): T[]`, `getSlideStartTimesSec(settings: VideoSettings): number[]`, `getBeatMarkerPercentages(beatTimesSec: number[] | undefined, totalDurationSec: number): number[]`

- [ ] **Step 1: Write failing Test 33 in `scripts/runTests.ts`**
  Assert `reorderArrayItem(['a','b','c'], 0, 2)` returns `['b','c','a']` and handles out-of-range safely; `getSlideStartTimesSec` calculates cumulative offsets with beat-synced durations; `getBeatMarkerPercentages` maps `[0.5, 1.5]` over `4s` to `[12.5, 37.5]` and returns `[]` for `0s`.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
- [ ] **Step 3: Implement `src/video/timelineUtils.ts` and add HTML5 drag-drop + reorder arrows + beat tick marks + input-safe keyboard shortcuts (`Space`, `ArrowLeft`/`ArrowRight`, `Delete`, `Ctrl/Cmd+Z`) to `MotionVideoStudio.tsx`**
- [ ] **Step 4: Run `npm.cmd run lint` and `npm.cmd test` to verify GREEN**
- [ ] **Step 5: Commit Task 6**

---

### Task 7: Press-and-Hold "Compare Original" Canvas Mode

**Files:**
- Modify: `src/video/videoEngine.ts`, `src/components/MotionVideoStudio.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Modifies: `renderExactFrame(ctx, bitmaps, activeSlides, settings, timeSec, width, height, skipPostEffects?: boolean)`
- Produces: `getCanvasPreviewModeLabel(compareOriginal: boolean): 'ORIGINAL (RAW)' | 'GRADED + FX'`

- [ ] **Step 1: Write failing Test 34 in `scripts/runTests.ts`**
  Import `getCanvasPreviewModeLabel` from `../src/video/videoEngine` and assert raw/graded labels plus `skipPostEffects` default behavior.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
- [ ] **Step 3: Add `skipPostEffects` option to `renderExactFrame` + `getCanvasPreviewModeLabel` in `src/video/videoEngine.ts` and add Hold-to-Compare button + badge in `MotionVideoStudio.tsx`**
- [ ] **Step 4: Run `npm.cmd run lint` and `npm.cmd test` to verify GREEN**
- [ ] **Step 5: Commit Task 7**

---

### Task 8: Sticky Mobile Preview + Tabbed Bottom Control Sheet

**Files:**
- Create: `src/video/studioTabs.ts`
- Modify: `src/components/MotionVideoStudio.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Produces: `StudioInspectorTabId` (`'motion' | 'look' | 'hooks' | 'audio'`), `STUDIO_INSPECTOR_TABS`, `getStudioInspectorTabs()`

- [ ] **Step 1: Write failing Test 35 in `scripts/runTests.ts`**
  Assert `getStudioInspectorTabs()` returns the 4 ordered tabs (`motion`, `look`, `hooks`, `audio`) with non-empty titles and mobile short labels.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
- [ ] **Step 3: Implement `src/video/studioTabs.ts` and wire sticky `< lg` canvas preview + tabbed bottom/inspector control switcher in `MotionVideoStudio.tsx`**
- [ ] **Step 4: Run `npm.cmd run lint` and `npm.cmd test` to verify GREEN**
- [ ] **Step 5: Commit Task 8**

---

### Task 9: Non-Blocking Background Export Queue Pill

**Files:**
- Create: `src/video/exportQueue.ts`
- Modify: `src/components/MotionVideoStudio.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Produces: `ExportJobStatus`, `ExportQueueItem`, `computeEtaSeconds(percentage: number, elapsedMs: number): number | null`, `upsertExportQueueItem(queue: ExportQueueItem[], item: ExportQueueItem): ExportQueueItem[]`

- [ ] **Step 1: Write failing Test 36 in `scripts/runTests.ts`**
  Assert `computeEtaSeconds(50, 4000) === 4`, `computeEtaSeconds(0, 1000) === null`, `computeEtaSeconds(100, 5000) === 0`, and `upsertExportQueueItem` updates existing jobs cleanly without duplicating IDs.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
- [ ] **Step 3: Implement `src/video/exportQueue.ts` and replace the blocking render overlay in `MotionVideoStudio.tsx` with a minimizable bottom-right Export Queue Pill (with Minimize/Expand toggle, ETA, Cancel, per-job Download, and Batch All 6 Variations export)**
- [ ] **Step 4: Run `npm.cmd run lint` and `npm.cmd test` to verify GREEN**
- [ ] **Step 5: Commit Task 9**

---

### Task 10: Guided 3-Step Flow, Contextual Shortcut Hints & Shortcuts Modal Update

**Files:**
- Create: `src/video/studioGuidance.ts`
- Modify: `src/components/MotionVideoStudio.tsx`, `src/components/KeyboardShortcutsModal.tsx`
- Test: `scripts/runTests.ts`

**Interfaces:**
- Produces: `StudioStepStatus`, `computeStudioStepReadiness(input: { slideCount: number; hasLookOrPreset: boolean; hasAudio: boolean; hasExported: boolean }): { steps: StudioStepStatus[]; completionPercent: number }`

- [ ] **Step 1: Write failing Test 37 in `scripts/runTests.ts`**
  Assert `computeStudioStepReadiness` reports 0% when empty, 33% when slides added, 67% when vibe/preset applied, and 100% when exported/audio configured.
- [ ] **Step 2: Run `npm.cmd test` to verify RED**
- [ ] **Step 3: Implement `src/video/studioGuidance.ts`, render interactive 3-step studio progress bar + shortcut kbd hints in `MotionVideoStudio.tsx`, and update `KeyboardShortcutsModal.tsx`**
- [ ] **Step 4: Run full verification: `npm.cmd run lint`, `npm.cmd test`, `npm.cmd run build`, plus live browser check at `http://localhost:3000/`**
- [ ] **Step 5: Commit Task 10**
