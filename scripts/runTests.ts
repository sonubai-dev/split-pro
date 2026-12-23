import fs from 'fs';
import path from 'path';
import { runSeniorEngineeringAudit } from '../src/lib/seniorTestSuite';
import { extractPosterFrameSafe } from '../src/lib/posterFrame';

async function main() {
  console.log('====================================================');
  console.log('   VISTAROAI SENIOR ENGINEERING VERIFICATION SUITE   ');
  console.log('====================================================\n');

  const suite = runSeniorEngineeringAudit();

  // Async Review Focus verification checks
  const posterSafe = (await extractPosterFrameSafe('')) === null && (await extractPosterFrameSafe('blob:revoked')) === null;
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Poster Frame Extractor Null-Safe on Invalid/Revoked URL',
    category: 'Video',
    passed: posterSafe,
    durationMs: 0.1,
    details: 'extractPosterFrameSafe returns null without throwing on empty or invalid URLs',
  });

  const vercelConfig = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'));
  const rewrites: Array<{ source: string; destination: string }> = vercelConfig.rewrites || [];
  const hasApiRewrite = rewrites.some((r) => r.source.startsWith('/api/'));
  const spaIdx = rewrites.findIndex((r) => r.source === '/(.*)');
  const spaOnlyOk = !hasApiRewrite && spaIdx === 0 && rewrites[0]?.destination === '/index.html';
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Vercel SPA-Only Rewrite (Zero Backend API Rewrites)',
    category: 'Security',
    passed: spaOnlyOk,
    durationMs: 0.1,
    details: `rewrites=${JSON.stringify(rewrites)}`,
  });

  const firebaseJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8'));
  const hasFirestoreAndHosting =
    Boolean(firebaseJson.firestore?.rules) &&
    Boolean(firebaseJson.firestore?.indexes) &&
    Boolean(firebaseJson.hosting?.public) &&
    Array.isArray(firebaseJson.hosting?.headers);
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Firebase Config Includes Firestore Rules, Indexes & Hardened Hosting',
    category: 'Security',
    passed: hasFirestoreAndHosting,
    durationMs: 0.1,
    details: `rules=${firebaseJson.firestore?.rules}, indexes=${firebaseJson.firestore?.indexes}, headers=${firebaseJson.hosting?.headers?.length ?? 0}`,
  });

  // Verify zero ws://localhost probes remain in frontend source (no Chrome device-permission prompt)
  const srcFiles: string[] = [];
  const walkSrc = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkSrc(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) srcFiles.push(full);
    }
  };
  walkSrc(path.resolve(process.cwd(), 'src'));
  const offendingFiles = srcFiles.filter((filePath) => {
    const content = fs.readFileSync(filePath, 'utf8');
    return (
      content.includes('ws://localhost') ||
      content.includes('http://localhost:3001') ||
      content.includes('http://localhost:3002')
    );
  });
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Zero Localhost WebSocket Probes in src/ (No Device Permission Prompt)',
    category: 'Security',
    passed: offendingFiles.length === 0,
    durationMs: 0.5,
    details: offendingFiles.length === 0
      ? `Scanned ${srcFiles.length} source files cleanly`
      : `Offending: ${offendingFiles.join(', ')}`,
  });

  // Test 26: Rendy Beat-Sync PCM onset detector & variable slide duration calculation
  let beatSyncPassed = false;
  let beatSyncDetails = 'Failed';
  try {
    const {
      detectBeatsFromPcm,
      buildBeatAlignedSlideDurations,
      computeBeatPulseFactor,
    } = await import('../src/video/beatSync');
    const { calculateTotalDuration, resolveSlideMotion } = await import('../src/video/videoEngine');

    const sampleRate = 8000;
    const pcm = new Float32Array(sampleRate * 4); // 4 seconds at 120 BPM (beat every 0.5s)
    for (let b = 0; b < 8; b++) {
      const center = Math.round((b * 0.5 + 0.1) * sampleRate);
      for (let i = 0; i < 320 && center + i < pcm.length; i++) {
        pcm[center + i] = 0.85 * Math.sin(i * 0.25);
      }
    }
    const beats = detectBeatsFromPcm(pcm, sampleRate);
    const aligned = buildBeatAlignedSlideDurations(3, beats.beatTimesSec, 2.5, 2);
    const pulseAtBeat = beats.beatTimesSec.length > 0 ? computeBeatPulseFactor(beats.beatTimesSec[0] + 0.02, beats.beatTimesSec) : 0;
    const total = calculateTotalDuration({
      aspectRatio: '9:16',
      resolution: '1080p',
      fps: 30,
      durationPerSlide: 2.5,
      slideDurationsSec: aligned,
      beatSyncEnabled: true,
      motionDefault: 'push_in',
      transition: 'fade',
      transitionDuration: 0.4,
      easing: 'ease-in-out',
      fitMode: 'cover',
      slides: aligned.map((_, idx) => ({ id: `s${idx}`, panelIndex: idx, included: true, motion: 'push_in' })),
    });
    const randCam = resolveSlideMotion('random', 1);

    beatSyncPassed =
      beats.beatTimesSec.length >= 4 &&
      beats.bpm >= 100 &&
      beats.bpm <= 140 &&
      aligned.length === 3 &&
      pulseAtBeat > 0.7 &&
      total > 3.0 &&
      randCam === 'parallax_left';
    beatSyncDetails = `beats=${beats.beatTimesSec.length}, bpm=${beats.bpm}, aligned=[${aligned.join(',')}], pulse=${pulseAtBeat.toFixed(2)}, total=${total}`;
  } catch (e: any) {
    beatSyncDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Rendy Beat-Sync PCM Onset Detector & Variable Timeline',
    category: 'Video',
    passed: beatSyncPassed,
    durationMs: 4,
    details: beatSyncDetails,
  });

  // Test 27: Rendy 6-Reel Variations Batch Generator
  let variationsPassed = false;
  let variationsDetails = 'Failed';
  try {
    const { generateRendyVariations } = await import('../src/video/rendyVariations');
    const vars = generateRendyVariations(4, [0.5, 1.0, 1.5, 2.0, 2.5], 120);
    const uniqueIds = new Set(vars.map((v) => v.id));
    variationsPassed =
      vars.length === 6 &&
      uniqueIds.size === 6 &&
      vars.every((v) => v.slideMotions.length === 4) &&
      vars.some((v) => v.visualEffect === 'water_shimmer') &&
      vars.some((v) => v.visualEffect === 'fire_embers') &&
      vars.some((v) => Boolean(v.viralHookText));
    variationsDetails = `count=${vars.length}, unique=${uniqueIds.size}, beatBpm=${vars[1]?.badge}`;
  } catch (e: any) {
    variationsDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Rendy 6-Reel Batch Variations & Procedural FX Generator',
    category: 'Video',
    passed: variationsPassed,
    durationMs: 1,
    details: variationsDetails,
  });

  // Test 28: URL-Synced Hash Routing & Deep-Linking
  let routerPassed = false;
  let routerDetails = 'Failed';
  try {
    const { parseViewFromHash, viewToHash, parsePresetFromHash } = await import('../src/lib/viewRouter');
    routerPassed =
      parseViewFromHash('') === 'home' &&
      parseViewFromHash('#/') === 'home' &&
      parseViewFromHash('#/slicer') === 'slicer' &&
      parseViewFromHash('#/video') === 'video' &&
      parseViewFromHash('#/slicer?preset=carousel') === 'slicer' &&
      parseViewFromHash('#/unknown') === 'home' &&
      viewToHash('home') === '#/' &&
      viewToHash('slicer') === '#/slicer' &&
      viewToHash('video') === '#/video' &&
      parsePresetFromHash('#/slicer?preset=carousel') === 'carousel' &&
      parsePresetFromHash('#/video') === null;
    routerDetails = `slicer=${parseViewFromHash('#/slicer')}, video=${parseViewFromHash('#/video')}, preset=${parsePresetFromHash('#/slicer?preset=carousel')}`;
  } catch (e: any) {
    routerDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'URL-Synced Hash Router & Deep-Link Parser',
    category: 'State',
    passed: routerPassed,
    durationMs: 1,
    details: routerDetails,
  });

  // Test 29: 1-Click Slicer-to-Motion Handoff Helper
  let handoffPassed = false;
  let handoffDetails = 'Failed';
  try {
    const { inferVideoAspectRatioFromPanels, buildHandoffSlideSpecs } = await import('../src/lib/motionHandoff');
    const portraitRatio = inferVideoAspectRatioFromPanels([
      { outputWidth: 1080, outputHeight: 1350 },
      { outputWidth: 1080, outputHeight: 1350 },
    ]);
    const wideRatio = inferVideoAspectRatioFromPanels([{ outputWidth: 1920, outputHeight: 1080 }]);
    const squareRatio = inferVideoAspectRatioFromPanels([{ outputWidth: 1080, outputHeight: 1080 }]);
    const emptyRatio = inferVideoAspectRatioFromPanels([]);
    const specs = buildHandoffSlideSpecs([
      { id: 'p1', index: 1, originalIndex: 1, row: 0, col: 0, sourceX: 0, sourceY: 0, sourceWidth: 1080, sourceHeight: 1350, outputWidth: 1080, outputHeight: 1350, filename: 'slide_1.png', format: 'png' },
      { id: 'p2', index: 2, originalIndex: 2, row: 0, col: 1, sourceX: 1080, sourceY: 0, sourceWidth: 1080, sourceHeight: 1350, outputWidth: 1080, outputHeight: 1350, filename: 'slide_2.png', format: 'png' },
    ]);
    handoffPassed =
      portraitRatio === '9:16' &&
      wideRatio === '16:9' &&
      squareRatio === '1:1' &&
      emptyRatio === '9:16' &&
      specs.length === 2 &&
      specs[0].id === 'p1' &&
      specs[0].motion === 'push_in' &&
      specs[1].motion === 'slide_right';
    handoffDetails = `portrait=${portraitRatio}, wide=${wideRatio}, square=${squareRatio}, slides=${specs.length}`;
  } catch (e: any) {
    handoffDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: '1-Click Slicer-to-Motion Studio Handoff Aspect & Slide Inference',
    category: 'Video',
    passed: handoffPassed,
    durationMs: 1,
    details: handoffDetails,
  });

  // Test 30: Zero-Friction Demo Storyboard Specs & SVG Blob Converter
  let demoPassed = false;
  let demoDetails = 'Failed';
  try {
    const { getDemoMotionStoryboardSpecs, svgDataUrlToBlob } = await import('../src/video/demoStoryboard');
    const specs = getDemoMotionStoryboardSpecs();
    const firstBlob = specs[0] ? svgDataUrlToBlob(specs[0].srcUrl) : null;
    demoPassed =
      specs.length === 3 &&
      specs.every((s) => s.srcUrl.startsWith('data:image/svg+xml') && s.width > 0 && s.height > 0 && Boolean(s.captionText)) &&
      firstBlob !== null &&
      firstBlob.type === 'image/svg+xml' &&
      firstBlob.size > 200;
    demoDetails = `slides=${specs.length}, blobSize=${firstBlob?.size ?? 0}`;
  } catch (e: any) {
    demoDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Demo Storyboard Offline Specs & SVG Blob Builder',
    category: 'Video',
    passed: demoPassed,
    durationMs: 1,
    details: demoDetails,
  });

  // Test 31: Social Safe-Zone Overlay Guides & Caption Overlap Detection
  let safeZonePassed = false;
  let safeZoneDetails = 'Failed';
  try {
    const { getSafeZoneMargins, isCaptionInUnsafeZone } = await import('../src/video/safeZones');
    const ig = getSafeZoneMargins('instagram_reels', '9:16');
    const tkBottomUnsafe = isCaptionInUnsafeZone('bottom', 'tiktok', '9:16');
    const tkTopUnsafe = isCaptionInUnsafeZone('top', 'tiktok', '9:16');
    const noneUnsafe = isCaptionInUnsafeZone('bottom', 'none', '9:16');
    safeZonePassed =
      ig.bottomRatio >= 0.25 &&
      ig.rightRatio >= 0.12 &&
      tkBottomUnsafe === true &&
      tkTopUnsafe === false &&
      noneUnsafe === false;
    safeZoneDetails = `igBottom=${ig.bottomRatio}, igRight=${ig.rightRatio}, tkBottomUnsafe=${tkBottomUnsafe}`;
  } catch (e: any) {
    safeZoneDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Social Safe-Zone Overlay Margins & Caption Overlap Detector',
    category: 'Video',
    passed: safeZonePassed,
    durationMs: 1,
    details: safeZoneDetails,
  });

  // Test 32: Motion Studio Undo/Redo Snapshot Stack & Draft Serialization
  let draftHistoryPassed = false;
  let draftHistoryDetails = 'Failed';
  try {
    const {
      createHistoryStack,
      pushHistorySnapshot,
      undoHistorySnapshot,
      redoHistorySnapshot,
    } = await import('../src/hooks/useMotionHistory');
    const { serializeDraftSnapshot, parseDraftSnapshot } = await import('../src/video/draftStorage');

    let stack = createHistoryStack({ count: 1 });
    stack = pushHistorySnapshot(stack, { count: 2 });
    stack = pushHistorySnapshot(stack, { count: 3 });
    const afterUndo = undoHistorySnapshot(stack);
    const afterRedo = redoHistorySnapshot(afterUndo);

    const rawJson = serializeDraftSnapshot({
      version: 1,
      savedAt: 1700000000000,
      settings: {
        aspectRatio: '9:16',
        resolution: '1080p',
        fps: 30,
        durationPerSlide: 3,
        motionDefault: 'push_in',
        transition: 'fade',
        transitionDuration: 0.5,
        easing: 'ease-in-out',
        fitMode: 'cover',
      },
      slides: [
        { id: 's1', name: 'slide-1.png', width: 1080, height: 1920, motion: 'push_in', included: true },
      ],
    });
    const parsedValid = parseDraftSnapshot(rawJson);
    const parsedCorrupt = parseDraftSnapshot('{broken json');
    const parsedWrongVer = parseDraftSnapshot('{"version":99}');

    draftHistoryPassed =
      stack.present.count === 3 &&
      afterUndo.present.count === 2 &&
      afterUndo.future.length === 1 &&
      afterRedo.present.count === 3 &&
      parsedValid !== null &&
      parsedValid.slides.length === 1 &&
      parsedCorrupt === null &&
      parsedWrongVer === null;
    draftHistoryDetails = `undo=${afterUndo.present.count}, redo=${afterRedo.present.count}, corruptSafe=${parsedCorrupt === null}`;
  } catch (e: any) {
    draftHistoryDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Motion Studio Undo/Redo Stack & Safe Draft Snapshot Parser',
    category: 'State',
    passed: draftHistoryPassed,
    durationMs: 1,
    details: draftHistoryDetails,
  });

  // Test 33: Drag-to-Reorder Filmstrip, Beat Markers & Keyboard Target Guard
  let timelinePassed = false;
  let timelineDetails = 'Failed';
  try {
    const {
      reorderArrayItem,
      getSlideStartTimesSec,
      getBeatMarkerPercentages,
      isEditableKeyboardTarget,
    } = await import('../src/video/timelineUtils');

    const reordered = reorderArrayItem(['a', 'b', 'c'], 0, 2);
    const boundsSafe = reorderArrayItem(['a', 'b'], -1, 1);
    const starts = getSlideStartTimesSec({
      aspectRatio: '9:16',
      resolution: '1080p',
      fps: 30,
      durationPerSlide: 2,
      beatSyncEnabled: true,
      slideDurationsSec: [1.5, 2.5, 2],
      motionDefault: 'push_in',
      transition: 'fade',
      transitionDuration: 0.5,
      easing: 'ease-in-out',
      fitMode: 'cover',
      slides: [
        { id: '1', panelIndex: 0, included: true, motion: 'push_in' },
        { id: '2', panelIndex: 1, included: true, motion: 'slide_left' },
        { id: '3', panelIndex: 2, included: true, motion: 'parallax_left' },
      ],
    });
    const ticks = getBeatMarkerPercentages([0.5, 1.5, 3.0], 4);
    const zeroDurTicks = getBeatMarkerPercentages([0.5], 0);

    timelinePassed =
      reordered.join(',') === 'b,c,a' &&
      boundsSafe.join(',') === 'a,b' &&
      starts.join(',') === '0,1.5,4' &&
      ticks.join(',') === '12.5,37.5,75' &&
      zeroDurTicks.length === 0 &&
      isEditableKeyboardTarget('INPUT') === true &&
      isEditableKeyboardTarget('TEXTAREA') === true &&
      isEditableKeyboardTarget('BUTTON') === false;
    timelineDetails = `reordered=[${reordered.join(',')}], starts=[${starts.join(',')}], ticks=[${ticks.join(',')}]`;
  } catch (e: any) {
    timelineDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Drag-to-Reorder Filmstrip, Beat Ticks & Keyboard Target Guard',
    category: 'Video',
    passed: timelinePassed,
    durationMs: 1,
    details: timelineDetails,
  });

  // Test 34: Press-and-Hold Compare Original Canvas Mode
  let comparePassed = false;
  let compareDetails = 'Failed';
  try {
    const videoEngine = await import('../src/video/videoEngine');
    const getCanvasPreviewModeLabel = (videoEngine as any).getCanvasPreviewModeLabel;
    const renderExactFrame = videoEngine.renderExactFrame;

    let fillTextCalls = 0;
    const mockCtx: any = {
      fillStyle: '#000',
      strokeStyle: '#000',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      lineWidth: 1,
      save() {},
      restore() {},
      translate() {},
      scale() {},
      clip() {},
      beginPath() {},
      rect() {},
      roundRect() {},
      fill() {},
      stroke() {},
      fillRect() {},
      drawImage() {},
      measureText() { return { width: 120 }; },
      fillText() { fillTextCalls++; },
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
    };
    const fakeBitmap: any = { width: 1080, height: 1920 };
    const testSettings: any = {
      aspectRatio: '9:16',
      resolution: '1080p',
      fps: 30,
      durationPerSlide: 3,
      motionDefault: 'push_in',
      transition: 'none',
      transitionDuration: 0,
      easing: 'ease-in-out',
      fitMode: 'cover',
      colorGrade: 'golden_hour',
      visualEffect: 'sunbeam_sweep',
      viralHook: { text: 'Test Hook', animation: 'pop', position: 'top' },
      slides: [{ id: 's1', panelIndex: 0, included: true, motion: 'push_in', caption: { text: 'Caption', position: 'bottom', size: 'medium', color: '#fff' } }],
    };

    fillTextCalls = 0;
    (renderExactFrame as any)(mockCtx, [fakeBitmap], testSettings.slides, testSettings, 0.5, 1080, 1920, true);
    const rawFillTextCalls = fillTextCalls;

    fillTextCalls = 0;
    (renderExactFrame as any)(mockCtx, [fakeBitmap], testSettings.slides, testSettings, 0.5, 1080, 1920, false);
    const gradedFillTextCalls = fillTextCalls;

    comparePassed =
      typeof getCanvasPreviewModeLabel === 'function' &&
      getCanvasPreviewModeLabel(true) === 'ORIGINAL (RAW)' &&
      getCanvasPreviewModeLabel(false) === 'GRADED + FX' &&
      rawFillTextCalls === 0 &&
      gradedFillTextCalls >= 2;
    compareDetails = `rawTextCalls=${rawFillTextCalls}, gradedTextCalls=${gradedFillTextCalls}`;
  } catch (e: any) {
    compareDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Compare Original Preview Mode & Post-Effects Bypass',
    category: 'Video',
    passed: comparePassed,
    durationMs: 1,
    details: compareDetails,
  });

  // Test 35: Mobile Tabbed Control Sheet Definitions
  let mobileTabsPassed = false;
  let mobileTabsDetails = 'Failed';
  try {
    const { getStudioInspectorTabs, isInspectorSectionVisible } = await import('../src/video/studioTabs');
    const tabs = getStudioInspectorTabs();
    const ids = tabs.map((t) => t.id).join(',');
    mobileTabsPassed =
      tabs.length === 4 &&
      ids === 'motion,look,hooks,audio' &&
      tabs.every((t) => Boolean(t.label) && Boolean(t.shortLabel)) &&
      isInspectorSectionVisible('look', 'look', true) === true &&
      isInspectorSectionVisible('look', 'audio', true) === false &&
      isInspectorSectionVisible('look', 'audio', false) === true;
    mobileTabsDetails = `tabs=[${ids}], mobileFilter=true`;
  } catch (e: any) {
    mobileTabsDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Mobile Studio Tabbed Control Sheet Definitions',
    category: 'State',
    passed: mobileTabsPassed,
    durationMs: 1,
    details: mobileTabsDetails,
  });

  // Test 36: Non-Blocking Export Queue ETA & State Upsert
  let exportQueuePassed = false;
  let exportQueueDetails = 'Failed';
  try {
    const { computeEtaSeconds, upsertExportQueueItem } = await import('../src/video/exportQueue');
    const etaHalf = computeEtaSeconds(50, 4000);
    const etaZero = computeEtaSeconds(0, 1000);
    const etaDone = computeEtaSeconds(100, 5000);
    const q1 = upsertExportQueueItem([], {
      id: 'job-1',
      label: 'Reel #1',
      status: 'rendering',
      percentage: 10,
      stage: 'Encoding',
      startedAt: 1000,
    });
    const q2 = upsertExportQueueItem(q1, {
      id: 'job-1',
      label: 'Reel #1',
      status: 'done',
      percentage: 100,
      stage: 'Ready',
      startedAt: 1000,
      sizeBytes: 120000,
    });
    exportQueuePassed =
      etaHalf === 4 &&
      etaZero === null &&
      etaDone === 0 &&
      q2.length === 1 &&
      q2[0].status === 'done' &&
      q2[0].sizeBytes === 120000;
    exportQueueDetails = `eta50=${etaHalf}s, etaDone=${etaDone}s, queueLen=${q2.length}`;
  } catch (e: any) {
    exportQueueDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Non-Blocking Background Export Queue ETA & State Upsert',
    category: 'Video',
    passed: exportQueuePassed,
    durationMs: 1,
    details: exportQueueDetails,
  });

  // Test 37: Guided 3-Step Flow Readiness Progress
  let guidancePassed = false;
  let guidanceDetails = 'Failed';
  try {
    const { computeStudioStepReadiness } = await import('../src/video/studioGuidance');
    const s0 = computeStudioStepReadiness({ slideCount: 0, hasLookOrPreset: false, hasAudio: false, hasExported: false });
    const s1 = computeStudioStepReadiness({ slideCount: 3, hasLookOrPreset: false, hasAudio: false, hasExported: false });
    const s2 = computeStudioStepReadiness({ slideCount: 3, hasLookOrPreset: true, hasAudio: false, hasExported: false });
    const s3 = computeStudioStepReadiness({ slideCount: 3, hasLookOrPreset: true, hasAudio: true, hasExported: true });
    guidancePassed =
      s0.steps.length === 3 &&
      s0.completionPercent === 0 &&
      s1.completionPercent === 33 &&
      s1.steps[0].completed === true &&
      s2.completionPercent === 67 &&
      s2.steps[1].completed === true &&
      s3.completionPercent === 100 &&
      s3.steps.every((st) => st.completed);
    guidanceDetails = `p0=${s0.completionPercent}%, p1=${s1.completionPercent}%, p2=${s2.completionPercent}%, p3=${s3.completionPercent}%`;
  } catch (e: any) {
    guidanceDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Guided 3-Step Motion Studio Readiness Tracker',
    category: 'State',
    passed: guidancePassed,
    durationMs: 1,
    details: guidanceDetails,
  });

  // Client-Only Resilience Pass (Firebase Auth-Only, IDB->LS Fallback, Blob GC & SafeZone Aspect Box)
  let reviewFixPassed = false;
  let reviewFixDetails = 'Failed';
  try {
    const firebaseMod = await import('../src/lib/firebase');
    const draftStorage = await import('../src/video/draftStorage');
    const safeZones = await import('../src/video/safeZones');
    const timelineUtils = await import('../src/video/timelineUtils');

    const saveDraftWithFallback = (draftStorage as any).saveDraftWithFallback;
    const getPreviewContainerClasses = (safeZones as any).getPreviewContainerClasses;
    const collectUnusedBlobUrls = (timelineUtils as any).collectUnusedBlobUrls;

    let fallbackJson = '';
    await saveDraftWithFallback?.(
      {
        version: 1,
        savedAt: Date.now(),
        settings: {
          aspectRatio: '9:16',
          resolution: '1080p',
          fps: 30,
          durationPerSlide: 3,
          motionDefault: 'push_in',
          transition: 'fade',
          transitionDuration: 0.5,
          easing: 'ease-in-out',
          fitMode: 'cover',
        },
        slides: [],
      },
      async () => false,
      (json: string) => {
        fallbackJson = json;
      }
    );

    const invalidSettingsParsed = draftStorage.parseDraftSnapshot('{"version":1,"settings":"bad","slides":[]}');
    const unusedBlobs = collectUnusedBlobUrls?.(
      ['blob:a', 'blob:b', 'https://example.com/ignored'],
      ['blob:a']
    );
    const wideClasses = getPreviewContainerClasses?.('16:9');
    const tallClasses = getPreviewContainerClasses?.('9:16');
    const fsService = await import('../src/lib/firestoreService');
    const cleanExport = fsService.sanitizeExportForFirestore({
      id: 'exp_1',
      filename: 'a'.repeat(300),
      timestamp: -5,
      count: 999,
      thumbnails: ['data:image/png;base64,huge'],
      slices: [{ index: 1, name: 's1.png', width: 1080, height: 1350 }],
    });
    const cleanDraft = fsService.sanitizeDraftForFirestore({
      version: 1,
      savedAt: 1700000000,
      settings: {
        aspectRatio: '9:16',
        resolution: '1080p',
        fps: 30,
        durationPerSlide: 3,
        motionDefault: 'push_in',
        transition: 'fade',
        transitionDuration: 0.5,
        easing: 'ease-in-out',
        fitMode: 'cover',
      },
      slides: [
        {
          id: 'slide_1',
          name: 'Slide 1',
          width: 1080,
          height: 1920,
          motion: 'handheld_walk_in',
          included: true,
        },
      ],
    });
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const indexesPath = path.resolve(process.cwd(), 'firestore.indexes.json');
    const rulesExist = fs.existsSync(rulesPath) && fs.existsSync(indexesPath);
    const rulesText = rulesExist ? fs.readFileSync(rulesPath, 'utf8') : '';
    const rulesStrictOk =
      rulesText.includes("rules_version = '2'") &&
      rulesText.includes('allow read, write: if false');

    const backendOk =
      typeof (firebaseMod as any).signInWithGoogle === 'function' &&
      typeof (firebaseMod as any).logOut === 'function' &&
      'db' in firebaseMod &&
      cleanExport.filename.length <= 240 &&
      cleanExport.count === 500 &&
      !('thumbnails' in cleanExport) &&
      cleanDraft.version === 1 &&
      !('blob' in cleanDraft.slides[0]) &&
      rulesStrictOk;

    reviewFixPassed =
      backendOk &&
      Boolean(fallbackJson) &&
      invalidSettingsParsed === null &&
      Array.isArray(unusedBlobs) &&
      unusedBlobs.length === 1 &&
      unusedBlobs[0] === 'blob:b' &&
      typeof wideClasses === 'string' &&
      wideClasses.includes('aspect-video') &&
      typeof tallClasses === 'string' &&
      tallClasses.includes('aspect-[9/16]');

    reviewFixDetails = `backendOk=${backendOk}, rulesStrict=${rulesStrictOk}, fallbackWritten=${Boolean(fallbackJson)}, unused=[${unusedBlobs?.join(',') ?? ''}]`;
  } catch (e: any) {
    reviewFixDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Firebase Backend Resilience: Auth+Firestore Sanitizers, Rules, IDB Fallback & Blob GC',
    category: 'Security',
    passed: reviewFixPassed,
    durationMs: 1,
    details: reviewFixDetails,
  });

  // Test 31: Regression test for undefined bitmap width crash during transitions & new handheld camera motions
  let motionGuardPassed = false;
  let motionGuardDetails = 'Failed';
  try {
    const { renderExactFrame, drawSlideLayer } = await import('../src/video/videoEngine');
    const { drawParallaxLayer } = await import('../src/video/rendyEffects');

    const drawCalls: Array<{ x: number; y: number; w: number; h: number }> = [];
    let rotations = 0;
    const mockCtx: any = {
      save() {},
      restore() {},
      fillRect() {},
      clearRect() {},
      translate() {},
      rotate() { rotations++; },
      beginPath() {},
      rect() {},
      ellipse() {},
      clip() {},
      measureText(text: string) { return { width: text.length * 8 }; },
      fillText() {},
      drawImage(_src: any, x: number, y: number, w: number, h: number) {
        drawCalls.push({ x, y, w, h });
      },
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
      fillStyle: '',
      strokeStyle: '',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      filter: 'none',
    };

    // 1. Direct undefined source calls must never throw
    drawSlideLayer(mockCtx, undefined as any, 1080, 1920, 'push_in', 0.5, 'cover', 'ease-in-out', 1);
    drawParallaxLayer(mockCtx, undefined as any, 1080, 1920, 'left', 0.5, 'cover', 'ease-in-out', 1);

    // 2. renderExactFrame across all transitions when second bitmap is missing
    const fakeBmp: any = { width: 1080, height: 1920 };
    const transitions = ['fade', 'slide', 'zoom', 'wipe', 'none'] as const;
    for (const transition of transitions) {
      renderExactFrame(
        mockCtx,
        [fakeBmp] as any,
        [
          { id: 's1', panelIndex: 0, included: true, motion: 'handheld_walk_in' },
          { id: 's2', panelIndex: 1, included: true, motion: 'handheld_pan_right' },
        ],
        {
          aspectRatio: '9:16',
          resolution: '1080p',
          fps: 30,
          durationPerSlide: 2,
          motionDefault: 'push_in',
          transition,
          transitionDuration: 0.5,
          easing: 'ease-in-out',
          fitMode: 'cover',
          slides: [],
        },
        1.8, // inside transition window between slide 0 and slide 1
        1080,
        1920
      );
    }

    // 3. Verify all 9 new realistic camera motions draw cleanly
    const newMotions = [
      'push_back',
      'handheld_walk_in',
      'handheld_walk_back',
      'handheld_pan_left',
      'handheld_pan_right',
      'handheld_float',
      'orbit_left',
      'orbit_right',
      'crash_zoom_in',
    ] as const;
    const beforeCount = drawCalls.length;
    for (const motion of newMotions) {
      drawSlideLayer(mockCtx, fakeBmp, 1080, 1920, motion, 0.45, 'cover', 'ease-in-out', 1);
    }
    const newDraws = drawCalls.length - beforeCount;

    motionGuardPassed = newDraws === newMotions.length && rotations > 0;
    motionGuardDetails = `transitionGuardsOk=true, newMotionsDrawn=${newDraws}/${newMotions.length}, tiltRotations=${rotations}`;
  } catch (e: any) {
    motionGuardDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Transition Undefined Bitmap Guard & Handheld Camera Motions',
    category: 'Video',
    passed: motionGuardPassed,
    durationMs: 1,
    details: motionGuardDetails,
  });

  // Test 32: Local Stdio MCP Server & Hashed API Key Token Lifecycle
  let mcpLocalPassed = false;
  let mcpLocalDetails = 'Failed';
  try {
    const mcpMod = await import('../mcp-server/index');
    const fsMod = await import('../src/lib/firestoreService');

    const rawToken = fsMod.generateApiKeyToken();
    const webHash = await fsMod.hashApiKeyToken(rawToken);
    const nodeHash = mcpMod.hashApiKey(rawToken);

    const server = mcpMod.createVistaroMcpServer(async () => ({
      db: null,
      uid: 'mcp_test_user',
      mode: 'local-offline',
    }));

    mcpLocalPassed =
      rawToken.startsWith('vst_live_') &&
      webHash.length === 64 &&
      webHash === nodeHash &&
      Boolean(server) &&
      typeof server.connect === 'function';

    mcpLocalDetails = `tokenPrefix=${rawToken.slice(0, 13)}, hashMatch=${webHash === nodeHash}, serverReady=${Boolean(server)}`;
  } catch (e: any) {
    mcpLocalDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Local Stdio MCP Server & Hashed API Key Contract',
    category: 'API',
    passed: mcpLocalPassed,
    durationMs: 2,
    details: mcpLocalDetails,
  });

  // Test 33: Auto-Director (Focal-Point Saliency, Speed-Ramp, Beat Zoom-Punch, Smart Caption & Plan)
  let autoDirPassed = false;
  let autoDirDetails = 'Failed';
  try {
    const {
      analyzeSlidePixels,
      applySpeedRamp,
      computeBeatZoomPunch,
      buildSmartCaptionStyle,
      runAutoDirector,
    } = await import('../src/video/autoDirector');

    // Synthetic 32x32 dark-blue image with bright white block on left side
    const w = 32;
    const h = 32;
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const isSubject = x >= 6 && x <= 12 && y >= 10 && y <= 22;
        buf[i] = isSubject ? 255 : 20;
        buf[i + 1] = isSubject ? 255 : 40;
        buf[i + 2] = isSubject ? 255 : 80;
        buf[i + 3] = 255;
      }
    }
    const profile = analyzeSlidePixels(buf, w, h);
    const rampMid = applySpeedRamp(0.35);
    const punchOnBeat = computeBeatZoomPunch(1.02, [1.0], 0.8);
    const capLight = buildSmartCaptionStyle(210, '9:16');
    const capDark = buildSmartCaptionStyle(60, '16:9');
    const plan = runAutoDirector([profile, { ...profile, focalX: 0.72 }, profile, profile], '9:16');

    const noConsecutiveRepeats = plan.slideMotions.every((m, idx) => idx === 0 || m !== plan.slideMotions[idx - 1]);
    autoDirPassed =
      profile.focalX < 0.5 &&
      rampMid > 0.5 && rampMid < 0.65 &&
      punchOnBeat > 1.0 && punchOnBeat <= 1.04 &&
      capLight.color === '#062C22' && capLight.position === 'top' &&
      capDark.color === '#FFFFFF' && capDark.position === 'bottom' &&
      plan.slideMotions.length === 4 &&
      noConsecutiveRepeats;
    autoDirDetails = `focalX=${profile.focalX}, rampMid=${rampMid.toFixed(2)}, punch=${punchOnBeat}, grade=${plan.colorGrade}, noRepeats=${noConsecutiveRepeats}`;
  } catch (e: any) {
    autoDirDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Auto-Director: Focal Saliency, Speed-Ramp, Beat Punch & Smart Captions',
    category: 'Video',
    passed: autoDirPassed,
    durationMs: 1,
    details: autoDirDetails,
  });

  suite.allPassed = suite.results.every((r) => r.passed);

  suite.results.forEach((r) => {
    const icon = r.passed ? '✅ PASS' : '❌ FAIL';
    console.log(`[${icon}] Test ${r.testNumber} [${r.category}]: ${r.name} (${r.durationMs}ms)`);
    console.log(`       Details: ${r.details}\n`);
  });

  console.log('----------------------------------------------------');
  console.log(`Total Tests: ${suite.results.length} | Passed: ${suite.results.filter((r) => r.passed).length} | Failed: ${suite.results.filter((r) => !r.passed).length}`);
  console.log(`Total Execution Time: ${suite.totalDurationMs}ms`);
  console.log(`Verdict: ${suite.allPassed ? 'ALL TESTS PASSED (100% HEALTHY)' : 'TEST FAILURES DETECTED'}`);
  console.log('====================================================');

  if (!suite.allPassed) {
    process.exit(1);
  }
}

main();
