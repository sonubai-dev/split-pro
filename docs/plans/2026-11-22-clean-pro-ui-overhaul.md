# Clean Pro UI/UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform Vistaro Studio into a minimalist, canvas-first creative instrument ("Clean Pro") that communicates its core value in under 5 seconds and gives creators a spacious, distraction-free slicing canvas.

**Architecture:** 
1. Slim 48px header with pill navigation and overflow `···` utility menu.
2. 5-second clarity Landing Page featuring an instant 1-click live sample carousel demo in the hero and 3 breathable capability columns.
3. Canvas-First Editor Workspace with collapsible sidebars, floating contextual quick-actions, a clean `[ Pro Tools ⚙ ]` popover for advanced settings, and an interactive Instagram Swipe Preview modal.

**Tech Stack:** React 18, TypeScript, Tailwind CSS, Lucide Icons, Vite, HTML5 Canvas, WebCodecs.

**Spec:** Approved Design Document in conversation turn (Clean Pro / Approach A).

---

## Global Constraints

- **Color Palette:** Strictly Studio Linen (`#F7F6F2`), Deep Obsidian (`#0B0E14`), Cadmium Amber (`#E05D26`), Slate Muted (`#64748B`). Absolutely NO purple/violet hues.
- **Privacy Standard:** Zero exposure of personal emails, admin identities, or sensitive credentials anywhere in the UI or codebase.
- **Performance Floor:** Retain sub-200kB initial bundle via lazy loading; zero lag during canvas drag operations.
- **Feature Preservation:** 8K upscaling, WebCodecs MP4 video generation, MCP Remote Server (`Port 3002`), and offline PWA service worker must remain 100% operational.

---

## Review Focus

1. Mobile responsiveness (390px viewport width) must never horizontally scroll or clip action buttons.
2. Floating contextual bar must remain crisp and accessible above zoomable canvas without obscuring slice handles.
3. 1-click demo art must render instantly without network latency or external API calls.
4. Collapsing/expanding the control panel must smoothly adjust canvas dimensions and maintain correct slice coordinates.
5. All batch export operations must download properly formatted ZIP archives with sequential slide naming.

---

## Tasks

### Task 1: Global AppHeader Refinement & Minimal Navigation
**Files:**
- Modify: `src/components/AppHeader.tsx`
- Test: Build check + visual verification

**Steps:**
- [ ] Reduce header height to a compact 48px (`h-12`) with frosted backdrop blur (`backdrop-blur-md bg-white/90 dark:bg-[#0B0F17]/90`).
- [ ] Center a clean pill-shaped view switcher: `[ Home | Slicer | Video Studio ]`.
- [ ] Group secondary utility actions (Keyboard Shortcuts, Recent Exports, MCP Agent Access, PWA Install) into a single sleek `[ ··· ]` dropdown trigger with clean flyout menu.
- [ ] Ensure primary `[ Open Studio → ]` button uses Cadmium Amber (`#E05D26`) styling.
- [ ] Verify light and dark mode contrast and responsive mobile drawer toggle.
- [ ] Verify TypeScript types and commit changes.

---

### Task 2: Landing Page Overhaul for 5-Second Clarity
**Files:**
- Modify: `src/components/LandingPage.tsx`
- Test: Build check + live demo interaction verification

**Steps:**
- [ ] Simplify Hero typography to high-impact statement: *"Split images into seamless carousels & motion videos."* with subline *"No Photoshop. Zero quality loss. 100% private in-browser slicing."*
- [ ] Introduce a dual-action hero widget with `[ Drop Panoramic Image ]` and `[ ⚡ Try 1-Click Sample Art ]`.
- [ ] Implement an instant live Instagram Carousel preview right in the hero upon clicking "Try Sample Art", displaying 3 numbered slice cards with interactive swipe indicators.
- [ ] Replace dense comparison tables with 3 clean, visual capability columns:
  - 1. Instagram Continuous Carousel
  - 2. Webtoon & Comic Vertical Strips
  - 3. 4K Motion Video Reels
- [ ] Add compact single-line trust indicator (*100% Client-Side • Zero Quality Loss • Works Offline*).
- [ ] Streamline FAQ accordion to 4 high-value questions.
- [ ] Verify TypeScript types and commit changes.

---

### Task 3: Canvas-First Editor Workspace & Floating Pro Controls
**Files:**
- Modify: `src/components/EditorWorkspace.tsx`
- Modify: `src/components/ControlPanel.tsx` (optional adjustments for compact rendering)
- Create/Modify: `src/components/SwipePreviewModal.tsx` (interactive mobile swipe modal)
- Test: Slicing canvas responsiveness, export test

**Steps:**
- [ ] Implement collapsible sidebar toggles (`isControlsOpen`, `isResultsOpen`) allowing the center `ImageCanvas` to expand to 100% width when desired.
- [ ] Add a floating contextual action bar mounted at the top-center of the canvas:
  - Aspect Ratio Selector (`4:5 Instagram`, `1:1 Square`, `9:16 Story`, `Custom`)
  - Slice Counter buttons (`-` count `+`)
  - Auto-detect gutters trigger (`⚡ Auto-Detect`)
  - `[ Pro Tools ⚙ ]` button that toggles an in-canvas popover for deep settings (8K upscaling, seam overlap, hex background color)
  - Primary `[ Export ZIP ]` trigger
- [ ] Purge lingering purple color styling in batch archive export buttons (`bg-purple-600` replaced with `#E05D26` / Amber).
- [ ] Add an interactive **"Swipe Preview"** modal accessible from the bottom thumbnail ribbon to test how continuous carousels feel on an Instagram feed before downloading.
- [ ] Verify TypeScript types and commit changes.

---

### Task 4: Full System Verification & Production Build
**Files:**
- Full codebase verification

**Steps:**
- [ ] Run `tsc --noEmit` and confirm 0 errors.
- [ ] Run `npm run build` and confirm production bundle succeeds.
- [ ] Inspect running application on `http://localhost:5173/` using browser verification tool across desktop and mobile.
- [ ] Verify MCP Remote Bridge connectivity on `http://localhost:3002`.
- [ ] Push clean commits to `origin/main`.
