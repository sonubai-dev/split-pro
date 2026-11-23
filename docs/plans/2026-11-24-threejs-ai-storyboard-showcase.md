# Implementation Plan: Three.js AI Storyboard Showcase & Landing Page Upload Decoupling

> **Task Slug:** `2026-11-24-threejs-ai-storyboard-showcase`  
> **Date:** November 24, 2026  
> **Author:** Frontend Specialist & 3D Web Architect  
> **Status:** In Progress

---

## 1. Objectives & Executive Summary
1. **Interactive Three.js 3D Showcase:**
   - Build a lightweight, hardware-accelerated WebGL 3D showcase component (`ThreeAiStoryboardShowcase.tsx`) demonstrating the transformation of an AI-generated storyboard (from ChatGPT, Midjourney, or DALL-E) into seamless multi-panel carousels and cinematic motion reels.
   - Theme: **Digital Marketing & Brand Product Storyboard** (e-commerce, luxury branding, clean conversion-focused visual narrative).
   - Mode: **Ambient Continuous 3D Loop** with interactive pointer tilt/rotation and mode toggle (3D Carousel Cards vs. 3D Smartphone Reel).
2. **Landing Page Refactoring & Upload Decoupling:**
   - Remove the direct file upload dropzone and hidden file inputs from `LandingPage.tsx`.
   - Replace with Dual Primary CTAs: **"Launch Storyboard Slicer"** and **"Launch Motion Reel Studio"** (both respecting the Studio Auth Gate).
   - Embed the Three.js 3D scene as the hero centerpiece.
   - Retain 100% of upload capabilities (drag-and-drop, file browsing, sample presets) inside `Dashboard.tsx`, `EditorWorkspace.tsx`, and `MotionVideoStudio.tsx`.
3. **Performance & Clean Code Guardrails:**
   - Install `three` and `@types/three` dependencies.
   - Lazy-load the Three.js canvas to preserve instant First Contentful Paint (<100ms).
   - Strict adherence to the color palette: Studio Linen (`#F7F6F2`), Deep Obsidian (`#0B0E14`), Cadmium Amber (`#E05D26`), Slate Muted (`#64748B`). Zero purple/violet styling.
   - Full WebGL memory lifecycle cleanup (geometry disposal, texture unloading, animation loop cancellation).

---

## 2. Technical Architecture & File Plan

### A. Dependency Management
- Add `three` (^0.174.0) and `@types/three` to `split-pro/package.json`.

### B. New Component: `split-pro/src/components/ThreeAiStoryboardShowcase.tsx`
- **Canvas Setup:**
  - `THREE.WebGLRenderer` with `antialias: true, alpha: true, powerPreference: 'high-performance'`.
  - Orthographic or gentle perspective camera (`fov: 45`) for isometric/modern 3D product rendering.
  - Directional and ambient lighting matching theme (Cadmium Amber rim light, warm white fill, obsidian drop shadows).
- **Procedural / Generated 3D Objects:**
  1. *AI Prompt Floating Pill:* High-resolution canvas texture rendering the ChatGPT prompt:
     `"Generate a 3-panel luxury product launch storyboard for Instagram carousel..."`
  2. *Single AI Storyboard Mesh:* 3-panel panoramic artwork plane with realistic bevels and glassmorphism borders.
  3. *Split Carousel Panel Meshes (3 Cards):* Floating in 3D perspective with continuous seamless image texture mapping. Smooth interpolation loop between unified storyboard and sliced floating cards.
  4. *Interactive Mouse Parallax:* Gentle tilt following pointer coordinates (`lerp` smoothing).
  5. *Mode Switcher:* Toggle between "Carousel 3D Flow" and "Reel 3D Flow" with smooth camera transition.
- **Cleanup:**
  - `dispose()` called on all geometries, textures, materials, and renderer on unmount.
  - Automatic fallback if WebGL is disabled or context is lost.

### C. Update: `split-pro/src/components/LandingPage.tsx`
- Remove:
  - `fileInputRef` and `<input type="file" ... />`.
  - `handleDrop`, `handleDragOver`, `handleDragLeave`, and the hero dropzone `<div>`.
- Add:
  - Dual Primary Action Buttons:
    - `Launch Storyboard Slicer` (Primary button with `Scissors` icon and `#E05D26` styling).
    - `Launch Motion Reel Studio` (Secondary button with `Film` icon and `#0B0E14` obsidian styling).
  - Suspended / Lazy-loaded `ThreeAiStoryboardShowcase` with seamless loading placeholder.
  - Direct bridge callback `onSampleSelected` if the user clicks "Slice This Storyboard" in the 3D demo.

### D. Update: `split-pro/src/lib/sampleArtGenerator.ts`
- Add dedicated `getBrandProductStoryboardSample()` returning a high-converting 3-panel digital marketing product storyboard.

---

## 3. Verification Criteria
1. `npm install three @types/three` succeeds.
2. `npx tsc --noEmit` returns 0 type errors.
3. `npm run build` generates production bundle without warnings.
4. Visual QA via Browser subagent:
   - Landing page hero displays headline, Dual Studio CTAs, and interactive Three.js 3D canvas.
   - Three.js scene runs smoothly at 60 FPS showing AI prompt -> single storyboard -> floating 3D carousel cards.
   - Landing page has zero upload buttons; clicking studio CTAs correctly enters Slicer or Motion Studio where uploads are located.
5. Git commit with descriptive message.
