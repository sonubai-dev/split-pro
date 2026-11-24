# Implementation Plan: Intuitive Visual AI Pipeline Redesign

> **Task Slug:** `2026-11-24-intuitive-visual-pipeline-redesign`  
> **Date:** November 24, 2026  
> **Status:** In Progress  
> **Target:** Replace abstract 3D boxes and disconnected examples with a crystal-clear, realistic 3-step AI pipeline (ChatGPT -> Vistaro -> Interactive Smartphone Mockup) using a unified Minimalist Coffee & Lifestyle Brand Storyboard.

---

## 1. Problem Statement & User Feedback Analysis
- **User Feedback:** *"any user can't understand how to use this app change ui or image or example or everything"*
- **Root Cause Analysis:**
  1. The 3D box was overly abstract: black boxes with wireframe lines in an empty canvas. It gave no visual indication of an actual phone, social post, or video reel.
  2. The landing page featured disconnected examples: AI prompts in the hero, an unrelated mountain panorama in the demo section, and generic text cards below.
  3. The core value proposition—**taking a single image from an AI tool like ChatGPT/Midjourney and turning it into an Instagram Carousel or Reel**—was buried in text rather than shown in a clear 3-step visual story.

---

## 2. Proposed Architecture & Solutions

### A. Dedicated Lifestyle Brand Storyboard Generator (`src/lib/sampleArtGenerator.ts`)
- Function: `getCoffeeBrandStoryboardSample()`
- Content: Minimalist artisan coffee brand launch ("01 THE ROAST", "02 THE POUR", "03 THE RITUAL").
- Continuous flow: An organic warm cream/espresso wave connects panels seamlessly across x=1080 and x=2160 cuts.
- Replaces both the abstract wireframe and the disconnected mountain photos across the entire landing page.

### B. New Component: `RealisticAiPipelineHero.tsx` (replaces `ThreeAiStoryboardShowcase.tsx`)
- **Step 1 (AI Input):** ChatGPT Prompt card with prompt text and AI generation output.
- **Step 2 (The Magic):** Vistaro Studio auto-slicing visualization with orange laser seams and 4:5 badges.
- **Step 3 (The Output):** A realistic smartphone mockup with an interactive toggle:
  - **Instagram Carousel Mode:** Realistic Instagram post with profile avatar, swipeable slides (user can click to swipe 1, 2, 3), and unbroken visual continuity.
  - **Motion Reel Mode:** Realistic vertical Reel/TikTok interface with Ken Burns camera pan, audio equalizer, and play/pause controls.
- **Direct CTA:** "Try This Storyboard in Studio" button pre-loading the sample directly into the slicer.

### C. Landing Page Overhaul (`src/components/LandingPage.tsx`)
- Mount `RealisticAiPipelineHero` as the centerpiece under the Dual Primary CTAs.
- Update the demo carousel section to use the Coffee Storyboard.
- Enhance the 3 feature cards with rich visual previews.

---

## 3. Verification Criteria
1. `npx tsc --noEmit` returns 0 errors.
2. `npm run build` succeeds cleanly.
3. Browser subagent visual verification:
   - Pipeline displays ChatGPT card -> Vistaro Slicer -> Phone Mockup.
   - User can click through Instagram slides and watch the seamless connection.
   - User can switch to Reel mode and watch the animated pan.
   - All examples on the page tell a unified, high-converting story.
4. Git commit and documentation.
