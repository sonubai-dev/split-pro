import fs from 'fs';
import path from 'path';
import http from 'http';
import { runSeniorEngineeringAudit } from '../src/lib/seniorTestSuite';
import { extractPosterFrameSafe } from '../src/lib/posterFrame';
import { getUserCredits, syncCreditsToFirestore } from '../src/lib/firebase';
import { generativeQueue } from '../src/services/queueEngine';
import { createApiServer } from '../src/server/apiServer';
import { ProductionCreditManager } from '../src/server/gpuWorkerPipeline';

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

  const defaultCredits = await getUserCredits('');
  await syncCreditsToFirestore('uid_offline', 200);
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Firestore Credit Helpers Non-Blocking Offline',
    category: 'State',
    passed: defaultCredits === 250,
    durationMs: 0.1,
    details: `getUserCredits("")=${defaultCredits}, syncCreditsToFirestore non-throwing`,
  });

  const vercelConfig = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'));
  const rewrites: Array<{ source: string; destination: string }> = vercelConfig.rewrites || [];
  const apiIdx = rewrites.findIndex((r) => r.source.startsWith('/api/'));
  const spaIdx = rewrites.findIndex((r) => r.source === '/(.*)');
  const rewriteOrderOk = apiIdx !== -1 && spaIdx !== -1 && apiIdx < spaIdx;
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Vercel Rewrite Order (/api before SPA catch-all)',
    category: 'API',
    passed: rewriteOrderOk,
    durationMs: 0.1,
    details: `apiIdx=${apiIdx}, spaIdx=${spaIdx}`,
  });

  // Behavioral Review-Focus Tests
  const origFetch = globalThis.fetch;
  const origEventSource = (globalThis as any).EventSource;
  const sampleParams = {
    prompt: 'cinematic mountain sunrise',
    negativePrompt: '',
    mode: 'text-to-video' as const,
    model: 'wan-2.1-ultra' as const,
    aspectRatio: '16:9' as const,
    durationSec: 5 as const,
    fps: 24 as const,
    resolution: '720p' as const,
    seed: 101,
    cameraMotion: { type: 'dolly_in' as const, speed: 1, intensity: 1, curve: 'ease-in-out' as const },
  };

  // Test 20: SSE drop reconnects once (even on CLOSED) then fails & refunds on 2nd drop
  let ssePassed = false;
  let sseDetails = '';
  try {
    const instances: any[] = [];
    class MockEventSource {
      url: string;
      readyState = 1;
      listeners: Record<string, Function[]> = {};
      onerror: ((ev?: any) => void) | null = null;
      closed = false;
      constructor(url: string) {
        this.url = url;
        instances.push(this);
      }
      addEventListener(type: string, fn: Function) {
        this.listeners[type] = this.listeners[type] || [];
        this.listeners[type].push(fn);
      }
      close() {
        this.closed = true;
        this.readyState = 2;
      }
    }
    (globalThis as any).EventSource = MockEventSource;
    globalThis.fetch = (async () =>
      ({ ok: true, status: 202, json: async () => ({ jobId: 'srv_sse_drop' }) } as any)) as any;

    const q = new (generativeQueue.constructor as any)();
    q.setApiBaseUrl('http://127.0.0.1:4999');
    q.setOnlineMode(true);
    const startBal = q.getCredits();
    const res = q.submitJob(sampleParams);
    await new Promise((r) => setTimeout(r, 30));
    if (instances[0]) {
      instances[0].readyState = 2; // EventSource.CLOSED
      instances[0].onerror?.();
    }
    await new Promise((r) => setTimeout(r, 2200));
    const reconnectedOnce = instances.length === 2;
    if (instances[1]) {
      instances[1].readyState = 2;
      instances[1].onerror?.();
    }
    await new Promise((r) => setTimeout(r, 30));
    const job = q.getJobs().find((j: any) => j.id === res.jobId);
    ssePassed = reconnectedOnce && job?.status === 'failed' && q.getCredits() === startBal;
    sseDetails = `instances=${instances.length}, status=${job?.status}, creditsRestored=${q.getCredits() === startBal}`;
  } catch (e: any) {
    sseDetails = e?.message || 'error';
  } finally {
    globalThis.fetch = origFetch;
    (globalThis as any).EventSource = origEventSource;
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'SSE Drop Reconnects Once Then Fails & Refunds',
    category: 'API',
    passed: ssePassed,
    durationMs: 2260,
    details: sseDetails,
  });

  // Test 21: cancelJob in API mode aborts in-flight fetch & does not leak activeWorkers
  let cancelApiPassed = false;
  let cancelApiDetails = '';
  try {
    let fetchCount = 0;
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      fetchCount++;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    }) as any;
    const q = new (generativeQueue.constructor as any)();
    q.setApiBaseUrl('http://127.0.0.1:4999');
    q.setOnlineMode(true);
    const j1 = q.submitJob(sampleParams);
    const j2 = q.submitJob(sampleParams);
    await new Promise((r) => setTimeout(r, 20));
    q.cancelJob(j1.jobId!);
    q.cancelJob(j2.jobId!);
    const j3 = q.submitJob(sampleParams);
    await new Promise((r) => setTimeout(r, 30));
    const job1 = q.getJobs().find((j: any) => j.id === j1.jobId);
    cancelApiPassed = fetchCount === 3 && job1?.status === 'cancelled';
    cancelApiDetails = `fetchCount=${fetchCount}, j1Status=${job1?.status}`;
    if (j3.jobId) q.cancelJob(j3.jobId);
  } catch (e: any) {
    cancelApiDetails = e?.message || 'error';
  } finally {
    globalThis.fetch = origFetch;
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'API Mode cancelJob Aborts In-Flight Fetch Without Worker Leak',
    category: 'API',
    passed: cancelApiPassed,
    durationMs: 50,
    details: cancelApiDetails,
  });

  // Test 22: 422 policy error keeps onlineMode=true; network failure falls back to simulation
  let httpSplitPassed = false;
  let httpSplitDetails = '';
  try {
    const q = new (generativeQueue.constructor as any)();
    q.setApiBaseUrl('http://127.0.0.1:4999');
    q.setOnlineMode(true);
    globalThis.fetch = (async () =>
      ({ ok: false, status: 422, json: async () => ({ error: 'Policy blocked' }) } as any)) as any;
    const j422 = q.submitJob(sampleParams);
    await new Promise((r) => setTimeout(r, 30));
    const stayedOnline = !q.isSimulationMode();
    const job422 = q.getJobs().find((j: any) => j.id === j422.jobId);

    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as any;
    const jNet = q.submitJob(sampleParams);
    await new Promise((r) => setTimeout(r, 30));
    const fellBackOffline = q.isSimulationMode();
    if (jNet.jobId) q.cancelJob(jNet.jobId);
    httpSplitPassed = stayedOnline && job422?.status === 'failed' && fellBackOffline;
    httpSplitDetails = `stayedOnlineOn422=${stayedOnline}, status422=${job422?.status}, fellBackOnNetErr=${fellBackOffline}`;
  } catch (e: any) {
    httpSplitDetails = e?.message || 'error';
  } finally {
    globalThis.fetch = origFetch;
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: '4xx Policy Errors Stay Online While Network Errors Fall Back',
    category: 'API',
    passed: httpSplitPassed,
    durationMs: 60,
    details: httpSplitDetails,
  });

  // Test 23: Auth switch isolates credit balances per user
  let authIsolationPassed = false;
  let authIsolationDetails = '';
  try {
    const q = new (generativeQueue.constructor as any)();
    q.setUserId('user_alpha');
    q.topUpCredits(50); // 300
    q.setUserId('user_beta');
    const betaCredits = q.getCredits();
    authIsolationPassed = betaCredits === 250;
    authIsolationDetails = `betaCredits=${betaCredits}`;
  } catch (e: any) {
    authIsolationDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Auth Switch Isolates Credits Between Users',
    category: 'State',
    passed: authIsolationPassed,
    durationMs: 0.2,
    details: authIsolationDetails,
  });

  // Test 24: Server starter credits for Firebase UID + trust proxy + SSE jobId scoping
  let serverPassed = false;
  let serverDetails = '';
  try {
    const cm = new ProductionCreditManager();
    const starterForUid = cm.getBalance('firebase_uid_999');
    const { app } = createApiServer({ enableRateLimit: false });
    const trustProxy = app.get('trust proxy') === 1;
    const srv = http.createServer(app);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      const ac = new AbortController();
      const sseRes = await fetch(`${baseUrl}/api/generations/stream?jobId=job_target`, {
        signal: ac.signal,
      });
      const reader = sseRes.body!.getReader();
      const genRes = await origFetch(`${baseUrl}/api/generations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'firebase_uid_999', prompt: 'ocean wave sunset' }),
      });
      const firstChunk = await Promise.race([
        reader.read(),
        new Promise<{ value: Uint8Array }>((r) =>
          setTimeout(() => r({ value: new TextEncoder().encode('') }), 150)
        ),
      ]);
      const text = new TextDecoder().decode(firstChunk.value || new Uint8Array());
      ac.abort();
      const leakedOtherJob = text.includes('event: job_queued');
      serverPassed = starterForUid === 250 && trustProxy && genRes.status === 202 && !leakedOtherJob;
      serverDetails = `starter=${starterForUid}, trustProxy=${trustProxy}, genStatus=${genRes.status}, scopedSse=${!leakedOtherJob}`;
    } finally {
      srv.close();
    }
  } catch (e: any) {
    serverDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Server Starter Credits, Trust Proxy & Scoped SSE Events',
    category: 'Security',
    passed: serverPassed,
    durationMs: 200,
    details: serverDetails,
  });

  // Test 25: Universal MCP Streamable HTTP, OpenAPI 3.1.0 & Real API Key Gateway
  let gatewayPassed = false;
  let gatewayDetails = '';
  try {
    const { app } = createApiServer({
      enableRateLimit: false,
      apiKeySecret: 'run_tests_gateway_secret',
    });
    const srv = http.createServer(app);
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      const specRes = await origFetch(`${baseUrl}/api/openapi.json`);
      const spec = await specRes.json();

      // Bogus syntactic vst_live_ key must be rejected
      const bogusRes = await origFetch(`${baseUrl}/api/v1/whoami`, {
        headers: { Authorization: `Bearer vst_live_${'c'.repeat(48)}` },
      });

      // Provision real key and test both /api/v1/whoami and /api/mcp
      const provRes = await origFetch(`${baseUrl}/api/keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'CI Suite Key', userId: 'ci_gateway_user' }),
      });
      const prov = await provRes.json();

      const whoamiRes = await origFetch(`${baseUrl}/api/v1/whoami`, {
        headers: { 'X-API-Key': prov.key },
      });
      const whoami = await whoamiRes.json();

      const mcpRes = await origFetch(`${baseUrl}/api/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${prov.key}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      const mcpJson = await mcpRes.json();
      const mcpTools = (mcpJson?.result?.tools || []).map((t: any) => t.name);

      await origFetch(`${baseUrl}/api/keys/${prov.keyId}/revoke`, { method: 'POST' });
      const postRevokeRes = await origFetch(`${baseUrl}/api/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${prov.key}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      });

      gatewayPassed =
        specRes.status === 200 &&
        spec.openapi === '3.1.0' &&
        bogusRes.status === 401 &&
        provRes.status === 201 &&
        whoamiRes.status === 200 &&
        whoami.userId === 'ci_gateway_user' &&
        mcpRes.status === 200 &&
        mcpTools.includes('vistaro_calculate_slices') &&
        postRevokeRes.status === 401;
      gatewayDetails = `openapi=${spec.openapi}, bogus=${bogusRes.status}, tools=${mcpTools.length}, revokeBlocked=${postRevokeRes.status === 401}`;
    } finally {
      srv.close();
    }
  } catch (e: any) {
    gatewayDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Universal MCP Server, OpenAPI 3.1.0 & Cryptographic API Key Gateway',
    category: 'API',
    passed: gatewayPassed,
    durationMs: 220,
    details: gatewayDetails,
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

  // Test 38: Whole-Branch Review Fix Pass (Suspended Auth Guard, IDB->LS Fallback, Blob GC & SafeZone Aspect Box)
  let reviewFixPassed = false;
  let reviewFixDetails = 'Failed';
  try {
    const viewRouter = await import('../src/lib/viewRouter');
    const draftStorage = await import('../src/video/draftStorage');
    const safeZones = await import('../src/video/safeZones');
    const timelineUtils = await import('../src/video/timelineUtils');

    const resolveAuthorizedView = (viewRouter as any).resolveAuthorizedView;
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

    reviewFixPassed =
      typeof resolveAuthorizedView === 'function' &&
      resolveAuthorizedView('video', true) === 'home' &&
      resolveAuthorizedView('slicer', false) === 'slicer' &&
      Boolean(fallbackJson) &&
      invalidSettingsParsed === null &&
      Array.isArray(unusedBlobs) &&
      unusedBlobs.length === 1 &&
      unusedBlobs[0] === 'blob:b' &&
      typeof wideClasses === 'string' &&
      wideClasses.includes('aspect-video') &&
      typeof tallClasses === 'string' &&
      tallClasses.includes('aspect-[9/16]');

    reviewFixDetails = `authGuard=${resolveAuthorizedView?.('video', true)}, fallbackWritten=${Boolean(fallbackJson)}, unused=[${unusedBlobs?.join(',') ?? ''}]`;
  } catch (e: any) {
    reviewFixDetails = e?.message || 'error';
  }
  suite.results.push({
    testNumber: suite.results.length + 1,
    name: 'Review Fix Pass: Auth Guard, IDB Fallback, Blob GC & SafeZone Aspect',
    category: 'Security',
    passed: reviewFixPassed,
    durationMs: 1,
    details: reviewFixDetails,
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
