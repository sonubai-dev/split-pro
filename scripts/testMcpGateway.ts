import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import http from 'http';
import {
  ApiKeyManager,
  createApiKeyAuthMiddleware,
  extractApiKey,
} from '../src/server/apiKeyService.js';
import {
  inspectImageBuffer,
  inspectImageSource,
  calculateSlicesHeadless,
  suggestLayoutsHeadless,
  sliceSvgStoryboardHeadless,
  planMotionVideoHeadless,
} from '../src/server/agentGateway.js';
import { ProductionCreditManager, DistributedGpuQueue } from '../src/server/gpuWorkerPipeline.js';
import { mountMcpRoutes } from '../src/server/mcpGateway.js';
import { createApiServer } from '../src/server/apiServer.js';

async function testTask1ApiKeyService() {
  console.log('\n--- TASK 1: API KEY SERVICE & AUTH MIDDLEWARE TESTS ---');

  const manager = new ApiKeyManager({
    signingSecret: 'unit_test_secret_key_2026',
    masterApiKey: 'vst_master_env_secret_123456',
  });

  // 1. Provision valid scoped key
  const provisioned = manager.createKey({
    name: 'Claude Desktop Agent',
    userId: 'user_alice',
    scopes: ['mcp:read', 'slicer:write'],
    rateLimitPerMin: 2,
  });

  assert.ok(provisioned.key.startsWith('vst_live_'), 'Key must start with vst_live_');
  assert.ok(provisioned.keyId.length >= 8, 'keyId missing');
  assert.equal(provisioned.userId, 'user_alice');
  assert.deepEqual(provisioned.scopes, ['mcp:read', 'slicer:write']);

  // 2. Verify valid key succeeds
  const validCheck = manager.verifyKey(provisioned.key);
  assert.equal(validCheck.valid, true, 'Issued key should validate cleanly');
  assert.equal(validCheck.record?.userId, 'user_alice');
  assert.equal(validCheck.record?.keyId, provisioned.keyId);

  // 3. Reject syntactic forged lookalike key
  const bogusKey = 'vst_live_' + 'a'.repeat(48);
  const forgedCheck = manager.verifyKey(bogusKey);
  assert.equal(forgedCheck.valid, false, 'Unissued synthetic vst_live_ token MUST be rejected');

  // 4. Reject tampered signature on real key
  const tamperedKey = provisioned.key.slice(0, -4) + 'ffff';
  const tamperedCheck = manager.verifyKey(tamperedKey);
  assert.equal(tamperedCheck.valid, false, 'Tampered HMAC key MUST be rejected');

  // 5. Verify stateless verification works on fresh manager with same signingSecret (serverless cold start)
  const coldStartManager = new ApiKeyManager({
    signingSecret: 'unit_test_secret_key_2026',
  });
  const coldCheck = coldStartManager.verifyKey(provisioned.key);
  assert.equal(coldCheck.valid, true, 'Signed key must survive serverless cold start with same secret');
  assert.equal(coldCheck.record?.userId, 'user_alice');

  // 6. List keys hides raw secret
  const listed = manager.listKeys('user_alice');
  assert.equal(listed.length, 1);
  assert.equal((listed[0] as any).key, undefined, 'Raw key must NEVER be exposed in listKeys');
  assert.ok(listed[0].prefix.startsWith('vst_live_'), 'Prefix should be shown');

  // 7. Env master key timing-safe verification
  const masterCheck = manager.verifyKey('vst_master_env_secret_123456');
  assert.equal(masterCheck.valid, true, 'Env master API key must pass');
  assert.equal(masterCheck.isMaster, true);
  assert.equal(manager.listKeys().some((k) => k.prefix.includes('vst_master')), false, 'Master key stays out of mutable list');

  // 8. Revocation blocks subsequent verification immediately
  const revoked = manager.revokeKey(provisioned.keyId, 'user_alice');
  assert.equal(revoked.revoked, true);
  const afterRevoke = manager.verifyKey(provisioned.key);
  assert.equal(afterRevoke.valid, false, 'Revoked key must fail verification');
  assert.equal(afterRevoke.reason, 'revoked');

  // 9. Middleware tests: missing/401, scope/403, rate-limit/429, ?api_key=, Bearer, x-api-key
  const scopedKey = manager.createKey({
    name: 'Read-only MCP Key',
    userId: 'user_bob',
    scopes: ['mcp:read'],
    rateLimitPerMin: 2,
  });

  const testApp = express();
  testApp.get(
    '/read',
    createApiKeyAuthMiddleware(manager, { requiredScope: 'mcp:read' }),
    (req: any, res) => {
      res.json({ ok: true, auth: req.agentAuth });
    }
  );
  testApp.post(
    '/write',
    createApiKeyAuthMiddleware(manager, { requiredScope: 'generations:write' }),
    (req: any, res) => {
      res.json({ ok: true, auth: req.agentAuth });
    }
  );

  const srv = http.createServer(testApp);
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`;

  try {
    // Missing auth -> 401 + WWW-Authenticate
    const noAuthRes = await fetch(`${baseUrl}/read`);
    assert.equal(noAuthRes.status, 401);
    assert.ok(noAuthRes.headers.get('www-authenticate')?.includes('Bearer'));

    // ?api_key= query extraction works (Request #1 of rate limit)
    const queryRes = await fetch(`${baseUrl}/read?api_key=${encodeURIComponent(scopedKey.key)}`);
    assert.equal(queryRes.status, 200);
    const queryJson = await queryRes.json();
    assert.equal(queryJson.auth.userId, 'user_bob');

    // Insufficient scope -> 403 (Request #2 of rate limit)
    const scopeRes = await fetch(`${baseUrl}/write`, {
      method: 'POST',
      headers: { 'x-api-key': scopedKey.key },
    });
    assert.equal(scopeRes.status, 403);

    // Rate limit exceeded -> 429 + Retry-After (Request #3)
    const rateRes = await fetch(`${baseUrl}/read`, {
      headers: { Authorization: `Bearer ${scopedKey.key}` },
    });
    assert.equal(rateRes.status, 429);
    assert.ok(rateRes.headers.get('retry-after'));

    // extractApiKey helper checks header priority cleanly
    assert.equal(
      extractApiKey({ headers: { authorization: 'Bearer abc123' }, query: {} } as any),
      'abc123'
    );
    assert.equal(
      extractApiKey({ headers: { 'x-vistaro-key': 'xyz789' }, query: {} } as any),
      'xyz789'
    );
  } finally {
    srv.close();
  }

  console.log('✅ Task 1 Tests Passed!\n');
}

async function testTask2HeadlessGateway() {
  console.log('--- TASK 2: HEADLESS GATEWAY, SSRF, SLICER, SVG ZIP & JOB TRACKER TESTS ---');

  // 1. Minimal PNG binary header parsing (1920x1080)
  const pngBuf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(pngBuf, 0);
  pngBuf.writeUInt32BE(13, 8);
  pngBuf.write('IHDR', 12, 'ascii');
  pngBuf.writeUInt32BE(1920, 16);
  pngBuf.writeUInt32BE(1080, 20);
  const pngMeta = inspectImageBuffer(pngBuf);
  assert.equal(pngMeta.format, 'png');
  assert.equal(pngMeta.width, 1920);
  assert.equal(pngMeta.height, 1080);

  // 2. SVG dimension inspection
  const dummySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
    <rect x="0" y="0" width="640" height="360" fill="#111"/>
    <rect x="640" y="0" width="640" height="360" fill="#222"/>
    <rect x="0" y="360" width="640" height="360" fill="#333"/>
    <rect x="640" y="360" width="640" height="360" fill="#444"/>
  </svg>`;
  const svgMeta = await inspectImageSource({ svgContent: dummySvg });
  assert.equal(svgMeta.format, 'svg');
  assert.equal(svgMeta.width, 1280);
  assert.equal(svgMeta.height, 720);

  // 3. SSRF protection blocks loopback / metadata / file schemes
  await assert.rejects(
    () => inspectImageSource({ url: 'http://127.0.0.1:4001/secret.png' }),
    /Blocked unsafe or private network URL/i
  );
  await assert.rejects(
    () => inspectImageSource({ url: 'http://169.254.169.254/latest/meta-data/' }),
    /Blocked unsafe or private network URL/i
  );
  await assert.rejects(
    () => inspectImageSource({ url: 'file:///etc/passwd' }),
    /Only http and https URLs are allowed/i
  );

  // 4. Layout suggestions & lossless slicing math (3x4:5 carousel)
  const suggestions = suggestLayoutsHeadless(3240, 1350, 'instagram_carousel');
  assert.ok(suggestions.presets.length > 0);
  assert.equal(suggestions.autoGrid.rows, 1);

  const calc = calculateSlicesHeadless({
    width: 3240,
    height: 1350,
    splitMode: 'vertical',
    parts: 3,
    namingPrefix: 'carousel',
  });
  assert.equal(calc.totalSlices, 3);
  assert.equal(calc.coverage.valid, true, 'Coverage must have 0 gaps and 0 overlaps');
  assert.equal(calc.slices[0].sourceWidth, 1080);
  assert.equal(calc.slices[0].sourceHeight, 1350);

  // 5. Headless SVG Storyboard Slicing + ZIP packaging
  const sliced = await sliceSvgStoryboardHeadless({
    svgContent: dummySvg,
    splitMode: 'grid',
    rows: 2,
    columns: 2,
    includeZipBase64: true,
    prefix: 'board',
  });
  assert.equal(sliced.totalPanels, 4);
  assert.ok(sliced.panels[0].svg.includes('viewBox="0 0 640 360"'));
  assert.ok(sliced.panels[3].svg.includes('viewBox="640 360 640 360"'));
  assert.ok(sliced.zipBase64, 'zipBase64 missing');
  const zipMagic = Buffer.from(sliced.zipBase64!, 'base64').subarray(0, 2).toString('ascii');
  assert.equal(zipMagic, 'PK', 'ZIP output must have valid PK header');

  // 6. Ken Burns motion timeline planning clamps zoom bounds cleanly
  const motion = planMotionVideoHeadless({
    slideCount: 3,
    fps: 60,
    durationPerSlide: 3,
    motionPreset: 'ken_burns_mix',
    zoomFactor: 5.0,
    aspectRatio: '9:16',
  });
  assert.equal(motion.slides.length, 3);
  assert.equal(motion.totalDurationSeconds, 9);
  assert.equal(motion.totalFrames, 540);
  assert.ok(motion.slides.every((s) => s.zoomEnd <= 2.5 && s.zoomStart >= 1.0));

  // 7. DistributedGpuQueue tracks getJobStatus across enqueue -> webhook completed
  const cm = new ProductionCreditManager();
  const q = new DistributedGpuQueue(cm);
  q.enqueueJob(
    {
      jobId: 'job_track_01',
      userId: 'user_track',
      model: 'wan-2.1-ultra',
      prompt: 'neon skyline timelapse',
      seed: 42,
      steps: 25,
      cfgScale: 7,
      cameraMotion: { type: 'dolly_in', speed: 1, intensity: 1, curve: 'ease-in-out' },
      resolution: { width: 1920, height: 1080 },
      durationSeconds: 5,
      fps: 30,
      webhookCallbackUrl: 'http://localhost:4001/api/webhooks/gpu',
      webhookSecret: 'sec',
    },
    15
  );
  const queuedSnap = q.getJobStatus('job_track_01');
  assert.equal(queuedSnap?.status, 'queued');
  q.handleWorkerWebhook(
    {
      jobId: 'job_track_01',
      status: 'completed',
      currentStep: 4,
      totalSteps: 4,
      progressPercent: 100,
      stepMessage: 'Done',
      outputMediaUrl: 'https://cdn.vistaro.io/out.mp4',
    },
    true
  );
  const doneSnap = q.getJobStatus('job_track_01');
  assert.equal(doneSnap?.status, 'completed');
  assert.equal(doneSnap?.outputMediaUrl, 'https://cdn.vistaro.io/out.mp4');

  console.log('✅ Task 2 Tests Passed!\n');
}

async function testTask3McpServer() {
  console.log('--- TASK 3: MCP STREAMABLE HTTP & LEGACY SSE SERVER TESTS ---');

  const keyManager = new ApiKeyManager({ signingSecret: 'mcp_test_secret_2026' });
  const creditManager = new ProductionCreditManager();
  const gpuQueue = new DistributedGpuQueue(creditManager);

  const readOnlyKey = keyManager.createKey({
    name: 'Read Only Agent',
    userId: 'user_mcp_ro',
    scopes: ['mcp:read'],
  });
  const fullKey = keyManager.createKey({
    name: 'Full Studio Agent',
    userId: 'user_mcp_rw',
    scopes: ['mcp:read', 'mcp:write', 'slicer:write', 'generations:write'],
  });

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  mountMcpRoutes(app, {
    apiKeyManager: keyManager,
    creditManager,
    gpuQueue,
    gpuWebhookSecret: 'dev_gpu_webhook_secret_2026',
  });

  const srv = http.createServer(app);
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`;

  try {
    // 1. Unauthenticated /api/mcp rejected with 401
    const unauthRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    assert.equal(unauthRes.status, 401);

    // 2. MCP initialize via ?api_key= query URL
    const initRes = await fetch(`${baseUrl}/api/mcp?api_key=${encodeURIComponent(fullKey.key)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'test-mcp-client', version: '1.0.0' },
        },
      }),
    });
    assert.equal(initRes.status, 200);
    const initJson = await initRes.json();
    assert.equal(initJson.result?.serverInfo?.name, 'vistaro-ai-gateway');

    // 3. MCP tools/list via Bearer header returns registered tools
    const listRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${fullKey.key}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    const toolNames = (listJson.result?.tools || []).map((t: any) => t.name);
    assert.ok(toolNames.includes('vistaro_calculate_slices'), 'Missing vistaro_calculate_slices tool');
    assert.ok(toolNames.includes('vistaro_generate_ai_video'), 'Missing vistaro_generate_ai_video tool');
    assert.ok(toolNames.includes('vistaro_slice_storyboard_grid'), 'Missing vistaro_slice_storyboard_grid tool');

    // 4. MCP tools/call headless vistaro_calculate_slices (zero open browsers!)
    const callSliceRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${fullKey.key}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'vistaro_calculate_slices',
          arguments: { width: 3240, height: 1350, splitMode: 'vertical', parts: 3 },
        },
      }),
    });
    assert.equal(callSliceRes.status, 200);
    const sliceRpc = await callSliceRes.json();
    assert.equal(sliceRpc.result?.isError, undefined);
    const parsedSlicePayload = JSON.parse(sliceRpc.result.content[0].text);
    assert.equal(parsedSlicePayload.totalSlices, 3);
    assert.equal(parsedSlicePayload.coverage.valid, true);

    // 5. MCP tools/call vistaro_generate_ai_video enforces generations:write scope
    const forbiddenGenRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'X-API-Key': readOnlyKey.key,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'vistaro_generate_ai_video',
          arguments: { prompt: 'Cyberpunk city flythrough at dusk' },
        },
      }),
    });
    assert.equal(forbiddenGenRes.status, 200);
    const forbiddenRpc = await forbiddenGenRes.json();
    assert.equal(forbiddenRpc.result?.isError, true, 'Read-only key must be denied generation');
    assert.ok(
      forbiddenRpc.result.content[0].text.includes('generations:write'),
      'Expected scope error message'
    );
    assert.equal(creditManager.getBalance('user_mcp_ro'), 250, 'No credits debited on denied call');

    // 6. MCP tools/call vistaro_generate_ai_video succeeds for fullKey and debits key owner
    const okGenRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'X-API-Key': fullKey.key,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'vistaro_generate_ai_video',
          arguments: { prompt: 'Futuristic coffee espresso swirl macro animation' },
        },
      }),
    });
    assert.equal(okGenRes.status, 200);
    const okGenRpc = await okGenRes.json();
    assert.equal(okGenRpc.result?.isError, undefined);
    const genOut = JSON.parse(okGenRpc.result.content[0].text);
    assert.ok(genOut.jobId, 'jobId missing from MCP generation output');
    assert.equal(creditManager.getBalance('user_mcp_rw'), 235, 'Credits must debit from verified key userId');

    // 7. Legacy SSE endpoint issues session endpoint event when authenticated
    const ac = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/mcp/sse?api_key=${encodeURIComponent(fullKey.key)}`, {
      signal: ac.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body!.getReader();
    const first = await reader.read();
    const sseChunk = new TextDecoder().decode(first.value);
    ac.abort();
    assert.ok(sseChunk.includes('/api/mcp/message?sessionId='), 'Legacy SSE must emit endpoint URL');
  } finally {
    srv.close();
  }

  console.log('✅ Task 3 Tests Passed!\n');
}

async function testTask4UnifiedGatewayAndOpenApi() {
  console.log('--- TASK 4: UNIFIED API GATEWAY, OPENAPI 3.1.0, KEYS LIFECYCLE & REST /api/v1/* TESTS ---');

  const { app, creditManager } = createApiServer({
    enableRateLimit: false,
    apiKeySecret: 'task4_signing_secret_2026',
  });

  const srv = http.createServer(app);
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`;

  try {
    // 1. OpenAPI 3.1.0 Spec Discovery
    const specRes = await fetch(`${baseUrl}/api/openapi.json`);
    assert.equal(specRes.status, 200);
    const spec = await specRes.json();
    assert.equal(spec.openapi, '3.1.0');
    assert.ok(spec.components?.securitySchemes?.BearerAuth, 'Missing BearerAuth scheme');
    assert.ok(spec.paths?.['/api/v1/slicer/calculate'], 'Missing slicer/calculate path in OpenAPI');
    assert.ok(spec.paths?.['/api/v1/slicer/slice-svg'], 'Missing slicer/slice-svg path in OpenAPI');
    assert.ok(spec.paths?.['/api/v1/generations'], 'Missing generations path in OpenAPI');
    assert.ok(spec.paths?.['/api/mcp'], 'Missing /api/mcp path in OpenAPI');

    // 2. Discovery AI Plugin Manifest
    const manifestRes = await fetch(`${baseUrl}/api/.well-known/ai-plugin.json`);
    assert.equal(manifestRes.status, 200);
    const manifest = await manifestRes.json();
    assert.ok(manifest.endpoints?.mcp_streamable_http?.endsWith('/api/mcp'));
    assert.ok(manifest.endpoints?.openapi?.endsWith('/api/openapi.json'));

    // 3. Provision key via POST /api/keys
    const provisionRes = await fetch(`${baseUrl}/api/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Gateway Agent Key',
        userId: 'user_gateway_01',
        scopes: ['mcp:read', 'mcp:write', 'slicer:write', 'generations:write'],
      }),
    });
    assert.equal(provisionRes.status, 201);
    const provisioned = await provisionRes.json();
    assert.ok(provisioned.key?.startsWith('vst_live_'), 'Expected vst_live_ key from /api/keys');
    assert.ok(provisioned.mcpAuthUrl?.includes('api_key='), 'Expected mcpAuthUrl');

    // 4. GET /api/keys returns masked record without raw key
    const listKeysRes = await fetch(`${baseUrl}/api/keys?userId=user_gateway_01`);
    assert.equal(listKeysRes.status, 200);
    const listKeysJson = await listKeysRes.json();
    assert.equal(listKeysJson.keys.length, 1);
    assert.equal(listKeysJson.keys[0].key, undefined, 'GET /api/keys must never leak raw secret');
    assert.equal(listKeysJson.keys[0].keyId, provisioned.keyId);

    // 5. Reject missing & forged keys on /api/v1/whoami
    const unauthWhoami = await fetch(`${baseUrl}/api/v1/whoami`);
    assert.equal(unauthWhoami.status, 401);

    const forgedWhoami = await fetch(`${baseUrl}/api/v1/whoami`, {
      headers: { Authorization: `Bearer vst_live_${'b'.repeat(48)}` },
    });
    assert.equal(forgedWhoami.status, 401);

    const validWhoami = await fetch(`${baseUrl}/api/v1/whoami`, {
      headers: { Authorization: `Bearer ${provisioned.key}` },
    });
    assert.equal(validWhoami.status, 200);
    const whoamiJson = await validWhoami.json();
    assert.equal(whoamiJson.valid, true);
    assert.equal(whoamiJson.userId, 'user_gateway_01');
    assert.equal(whoamiJson.credits, 250);

    // 6. SSRF rejection on POST /api/v1/images/inspect
    const ssrfRes = await fetch(`${baseUrl}/api/v1/images/inspect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': provisioned.key,
      },
      body: JSON.stringify({ url: 'http://127.0.0.1:4001/api/health' }),
    });
    assert.equal(ssrfRes.status, 400);

    // 7. SVG Storyboard Slicing + ZIP via REST Gateway
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="#111"/></svg>`;
    const sliceRes = await fetch(`${baseUrl}/api/v1/slicer/slice-svg`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': provisioned.key,
      },
      body: JSON.stringify({ svgContent: svg, rows: 2, columns: 2, includeZipBase64: true }),
    });
    assert.equal(sliceRes.status, 200);
    const sliceJson = await sliceRes.json();
    assert.equal(sliceJson.data.totalPanels, 4);
    assert.ok(sliceJson.data.zipBase64);

    // 8. Generation Ownership Isolation (cannot spoof victim userId) + Status + Cancel Refund
    creditManager.setBalance('victim_user', 500);
    const genRes = await fetch(`${baseUrl}/api/v1/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provisioned.key}`,
      },
      body: JSON.stringify({
        userId: 'victim_user', // spoof attempt
        prompt: 'High speed cyber drone flight through neon mist',
        durationSeconds: 5,
      }),
    });
    assert.equal(genRes.status, 202);
    const genData = await genRes.json();
    assert.equal(genData.userId, 'user_gateway_01', 'Must attribute job strictly to verified key owner');
    assert.equal(creditManager.getBalance('victim_user'), 500, 'Victim credits must never be touched');
    assert.equal(creditManager.getBalance('user_gateway_01'), 235);

    const statusRes = await fetch(`${baseUrl}/api/v1/generations/${genData.jobId}`, {
      headers: { 'X-API-Key': provisioned.key },
    });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.data.status, 'queued');

    const cancelRes = await fetch(`${baseUrl}/api/v1/generations/${genData.jobId}/cancel`, {
      method: 'POST',
      headers: { 'X-API-Key': provisioned.key },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(creditManager.getBalance('user_gateway_01'), 250);

    // 9. Unified RPC /api/v1/tools/execute
    const rpcRes = await fetch(`${baseUrl}/api/v1/tools/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': provisioned.key,
      },
      body: JSON.stringify({
        tool: 'vistaro_plan_motion_video',
        args: { slideCount: 4, fps: 30, aspectRatio: '9:16' },
      }),
    });
    assert.equal(rpcRes.status, 200);
    const rpcJson = await rpcRes.json();
    assert.equal(rpcJson.data.slides.length, 4);

    // 10. Revoke key blocks BOTH REST /api/v1/whoami AND MCP /api/mcp immediately
    const revokeRes = await fetch(`${baseUrl}/api/keys/${provisioned.keyId}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(revokeRes.status, 200);

    const afterRevokeWhoami = await fetch(`${baseUrl}/api/v1/whoami`, {
      headers: { Authorization: `Bearer ${provisioned.key}` },
    });
    assert.equal(afterRevokeWhoami.status, 401);

    const afterRevokeMcp = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${provisioned.key}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    assert.equal(afterRevokeMcp.status, 401);
  } finally {
    srv.close();
  }

  console.log('✅ Task 4 Tests Passed!\n');
}

async function testReviewSecurityAndHardeningFixes() {
  console.log('--- REVIEW FIX PASS: SECURITY, AUTH, SSRF, SVG XSS, ZIP SLIP & ZOD VALIDATION ---');

  // 1. Production mode fail-closed when API_KEY_SECRET unset
  const prevNodeEnv = process.env.NODE_ENV;
  const prevApiKeySecret = process.env.API_KEY_SECRET;
  const prevAdminSecret = process.env.VISTARO_ADMIN_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.API_KEY_SECRET;
    delete process.env.VISTARO_ADMIN_SECRET;
    assert.throws(() => new ApiKeyManager(), /API_KEY_SECRET/);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevApiKeySecret !== undefined) process.env.API_KEY_SECRET = prevApiKeySecret;
    if (prevAdminSecret !== undefined) process.env.VISTARO_ADMIN_SECRET = prevAdminSecret;
  }

  // 2. Underscore/question-mark in userId survives cold-start token verification & raw revocation
  const sharedRevocations = new Set<string>();
  const sharedStore = {
    isRevoked: async (keyId: string) => sharedRevocations.has(keyId),
    markRevoked: async (keyId: string) => {
      sharedRevocations.add(keyId);
    },
  };
  const mgrA = new ApiKeyManager({ signingSecret: 'cross_instance_secret', revocationStore: sharedStore });
  const mgrB = new ApiKeyManager({ signingSecret: 'cross_instance_secret', revocationStore: sharedStore });
  const trickyUserKey = mgrA.createKey({ userId: 'uid_special_?_test', name: 'Special Chars' });
  const coldVerify = await mgrB.verifyKeyAsync(trickyUserKey.key);
  assert.equal(coldVerify.valid, true, 'Special chars in userId must survive cold-start token parse');
  assert.equal(coldVerify.record?.userId, 'uid_special_?_test');

  // Revoke using RAW key on cold instance B with ownership check
  const wrongOwnerRevoke = await mgrB.revokeKeyAsync(trickyUserKey.key, 'other_user');
  assert.equal(wrongOwnerRevoke.revoked, false);
  const okRevoke = await mgrB.revokeKeyAsync(trickyUserKey.key, 'uid_special_?_test');
  assert.equal(okRevoke.revoked, true);
  const postCrossRevoke = await mgrA.verifyKeyAsync(trickyUserKey.key);
  assert.equal(postCrossRevoke.valid, false, 'Cross-instance revocation store must block key on instance A');

  // 3. Firebase RS256 JWT verification & strict privilege/ownership boundaries
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const x509Pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const makeJwt = (payload: Record<string, any>, sign = true, alg = 'RS256') => {
    const hdr = Buffer.from(JSON.stringify({ alg, kid: 'test_kid_1', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    if (!sign) return `${hdr}.${body}.forgedsig`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${hdr}.${body}`);
    const sig = signer.sign(privateKey).toString('base64url');
    return `${hdr}.${body}.${sig}`;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const validUserJwt = makeJwt({
    sub: 'firebase_uid_real',
    user_id: 'firebase_uid_real',
    iss: 'https://securetoken.google.com/vistaro-test',
    aud: 'vistaro-test',
    iat: nowSec - 10,
    exp: nowSec + 300,
  });
  const forgedJwt = makeJwt(
    {
      sub: 'victim_uid',
      user_id: 'victim_uid',
      iss: 'https://securetoken.google.com/vistaro-test',
      aud: 'vistaro-test',
      iat: nowSec - 10,
      exp: nowSec + 300,
    },
    false,
    'none'
  );

  const prevReqAuth = process.env.VISTARO_REQUIRE_PROVISION_AUTH;
  process.env.VISTARO_REQUIRE_PROVISION_AUTH = 'true';
  const { app, gpuQueue } = createApiServer({
    enableRateLimit: false,
    apiKeySecret: 'review_secret_2026',
    firebaseProjectId: 'vistaro-test',
    firebaseCertsLoader: async () => ({ test_kid_1: x509Pem }),
    revocationStore: sharedStore,
  });
  const srv = http.createServer(app);
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`;

  try {
    // 3a. Forged unsigned JWT blocked
    const forgedKeyRes = await fetch(`${baseUrl}/api/keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${forgedJwt}`,
      },
      body: JSON.stringify({ userId: 'victim_uid', name: 'Forged' }),
    });
    assert.equal(forgedKeyRes.status, 403, 'Forged unsigned JWT MUST be rejected');

    // 3b. Valid RS256 user JWT cannot escalate to admin OR mint key for victim_uid
    const escalatedRes = await fetch(`${baseUrl}/api/keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${validUserJwt}`,
      },
      body: JSON.stringify({
        userId: 'victim_uid',
        name: 'User Key',
        scopes: ['mcp:read', 'slicer:write', 'generations:write', 'admin'],
      }),
    });
    assert.equal(escalatedRes.status, 201);
    const createdUserKey = await escalatedRes.json();
    assert.equal(createdUserKey.userId, 'firebase_uid_real', 'Non-admin userId must derive from verified JWT sub');
    assert.equal(createdUserKey.scopes.includes('admin'), false, 'Non-admin must NOT grant itself admin scope');

    // 3c. Non-admin cannot enumerate keys without userId or another user's keys
    const listAllRes = await fetch(`${baseUrl}/api/keys`, {
      headers: { Authorization: `Bearer ${validUserJwt}` },
    });
    assert.equal(listAllRes.status, 403, 'Non-admin cannot omit userId to list all keys');

    const listOtherRes = await fetch(`${baseUrl}/api/keys?userId=victim_uid`, {
      headers: { Authorization: `Bearer ${validUserJwt}` },
    });
    assert.equal(listOtherRes.status, 403, 'Non-admin cannot list another users keys');

    // 4. IPv6 [::1], fe80::1, unresolvable host return 400 (never 500)
    const v6Loop = await fetch(`${baseUrl}/api/v1/images/inspect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': createdUserKey.key },
      body: JSON.stringify({ url: 'http://[::1]:4001/secret.png' }),
    });
    assert.equal(v6Loop.status, 400, 'Bracketed IPv6 loopback must return 400 not 500');

    const v6LinkLocal = await fetch(`${baseUrl}/api/v1/images/inspect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': createdUserKey.key },
      body: JSON.stringify({ url: 'http://[febf::1]/secret.png' }),
    });
    assert.equal(v6LinkLocal.status, 400, 'fe80::/10 link-local IPv6 must return 400');

    // 5. Zod validation prevents NaN slices, constructor prototype lookup, non-string /api/keys TypeError
    const nanCalcRes = await fetch(`${baseUrl}/api/v1/slicer/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': createdUserKey.key },
      body: JSON.stringify({ width: 'not-a-number', height: 1000 }),
    });
    assert.equal(nanCalcRes.status, 400);

    const protoMotionRes = await fetch(`${baseUrl}/api/v1/motion/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': createdUserKey.key },
      body: JSON.stringify({ slideCount: 3, aspectRatio: 'constructor' }),
    });
    assert.equal(protoMotionRes.status, 400);

    const badKeyBodyRes = await fetch(`${baseUrl}/api/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validUserJwt}` },
      body: JSON.stringify({ name: { bad: 1 } }),
    });
    assert.equal(badKeyBodyRes.status, 400);

    // 6. SVG XSS, Doctype block, <?xml?> prolog preservation & Zip Slip prevention
    const doctypeRes = await fetch(`${baseUrl}/api/v1/slicer/slice-svg`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': createdUserKey.key },
      body: JSON.stringify({
        svgContent: '<!DOCTYPE svg [<!ENTITY x "y">]><svg width="400" height="400"></svg>',
      }),
    });
    assert.equal(doctypeRes.status, 400, 'DOCTYPE/ENTITY must be rejected');

    const xssSvg = `<?xml version="1.0" encoding="UTF-8"?>
      <!-- storyboard comment > -->
      <svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400">
        <script>alert('xss')</script>
        <foreignObject width="100" height="100"><body xmlns="http://www.w3.org/1999/xhtml"><p>hi</p></body></foreignObject>
        <rect x="0" y="0" width="800" height="400" onclick="steal()" onload="steal()" fill="#123456"/>
        <a href="javascript:alert(1)"><text x="10" y="20">Link</text></a>
      </svg>`;
    const cleanSliceRes = await fetch(`${baseUrl}/api/v1/slicer/slice-svg`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': createdUserKey.key },
      body: JSON.stringify({
        svgContent: xssSvg,
        splitMode: 'vertical',
        parts: 2,
        prefix: '../../evil/path',
      }),
    });
    assert.equal(cleanSliceRes.status, 200);
    const cleanSliceJson = await cleanSliceRes.json();
    assert.ok(!cleanSliceJson.data.panels[0].svg.includes('<script'), 'Script tags must be stripped');
    assert.ok(!cleanSliceJson.data.panels[0].svg.includes('<foreignObject'), 'foreignObject must be stripped');
    assert.ok(!cleanSliceJson.data.panels[0].svg.includes('onclick='), 'Event handlers must be stripped');
    assert.ok(!cleanSliceJson.data.panels[0].svg.includes('javascript:'), 'javascript: URIs must be stripped');
    assert.ok(!cleanSliceJson.data.panels[0].svg.includes('storyboard comment'), 'Pre-root comments must not leak into innerContent');
    assert.ok(!cleanSliceJson.data.panels[0].filename.includes('..'), 'Zip slip .. path must be sanitized');
    assert.ok(!cleanSliceJson.data.panels[0].filename.includes('/'), 'Zip slip slash must be sanitized');

    // 7. DoS cap on customVLines > 50
    const dosLinesRes = await fetch(`${baseUrl}/api/v1/slicer/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': createdUserKey.key },
      body: JSON.stringify({
        width: 2000,
        height: 2000,
        splitMode: 'custom',
        customVLines: Array.from({ length: 100 }, (_, i) => i * 10 + 5),
      }),
    });
    assert.equal(dosLinesRes.status, 400, 'Excessive custom split lines must return 400');

    // 8. MCP Host header injection blocked on webhookCallbackUrl + customVLines/autoOrientation preserved
    const hostGenRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Host: 'attacker.evil.com',
        Authorization: `Bearer ${createdUserKey.key}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 77,
        method: 'tools/call',
        params: {
          name: 'vistaro_generate_ai_video',
          arguments: { prompt: 'Ocean aerial shot at golden hour' },
        },
      }),
    });
    assert.equal(hostGenRes.status, 200);
    const hostGenRpc = await hostGenRes.json();
    const enqOut = JSON.parse(hostGenRpc.result.content[0].text);
    assert.ok(!enqOut.streamUrl.includes('attacker.evil.com'), 'Spoofed Host must NOT reach returned streamUrl');

    // Check internal job queue status didn't get attacker webhook & doesn't overwrite cancelled status
    await fetch(`${baseUrl}/api/v1/generations/${enqOut.jobId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${createdUserKey.key}` },
    });
    gpuQueue.handleWorkerWebhook(
      {
        jobId: enqOut.jobId,
        status: 'completed',
        currentStep: 4,
        totalSteps: 4,
        progressPercent: 100,
        stepMessage: 'Late completion',
        outputMediaUrl: 'https://cdn.vistaro.io/late.mp4',
      },
      true
    );
    assert.equal(gpuQueue.getJobStatus(enqOut.jobId)?.status, 'cancelled', 'Late webhook must not overwrite cancelled status');
  } finally {
    srv.close();
    if (prevReqAuth !== undefined) process.env.VISTARO_REQUIRE_PROVISION_AUTH = prevReqAuth;
    else delete process.env.VISTARO_REQUIRE_PROVISION_AUTH;
  }

  console.log('✅ Review Fix Pass Tests Passed!\n');
}

async function main() {
  await testTask1ApiKeyService();
  await testTask2HeadlessGateway();
  await testTask3McpServer();
  await testTask4UnifiedGatewayAndOpenApi();
  await testReviewSecurityAndHardeningFixes();
}

main().catch((err) => {
  console.error('❌ Test Suite Failed:', err);
  process.exit(1);
});
