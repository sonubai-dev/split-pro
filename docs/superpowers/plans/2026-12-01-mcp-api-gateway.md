# VistaroAI Universal MCP Server & Agent API Gateway — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a production-ready Model Context Protocol (MCP) Server and Versioned REST Agent API Gateway directly inside VistaroAI's unified Express/Vercel backend so any external AI agent can authenticate via MCP URL or API key and run headless slicing, motion planning, and AI video generation alongside optional live browser studio control.

**Architecture:** All MCP transports (`StreamableHTTPServerTransport` at `/api/mcp` and legacy `SSEServerTransport` at `/api/mcp/sse`), cryptographic `vst_live_*` API key auth (`src/server/apiKeyService.ts`), headless image/slicer/motion execution (`src/server/agentGateway.ts`), OpenAPI 3.1.0 discovery (`src/server/openApiGenerator.ts`), and `/api/v1/*` routes mount inside `createApiServer()` (`src/server/apiServer.ts`), deployed automatically via `api/index.ts` and `vercel.json`. The Studio UI (`src/components/AgentDrawer.tsx`) mints server-verified keys and exposes live dynamic integration configs.

**Tech Stack:** Express 4, `@modelcontextprotocol/sdk` v1.32.2 (`StreamableHTTPServerTransport`, `SSEServerTransport`, `McpServer`), `zod`, Node `crypto`, `jszip`, pure TypeScript `calculateSlices` / `validateSliceCoverage` / `CREATOR_PRESETS`, React 19, `tsx`, `esbuild`.

**Spec:** `docs/superpowers/specs/2026-12-01-mcp-api-gateway-design.md`

## Global Constraints

- `npm.cmd run lint` (`tsc --noEmit`) must pass cleanly after every task.
- All 24 existing tests in `npm.cmd test` (`scripts/runTests.ts`) must remain passing.
- `npm.cmd run build` and `npm.cmd run build:api` (`esbuild` bundle for Vercel) must succeed with zero native C++ binaries (`sharp`/`canvas` forbidden).
- Never accept arbitrary syntactic `vst_live_*` strings without cryptographic verification.
- Never leak raw API keys in `GET /api/keys` listings after initial creation.
- Preserve all existing `/api/generations*`, `/api/uploads/presign`, `/api/credits/:userId`, webhook, and `window.VistaroAI` contracts.
- Commit after each completed task with `feat(gateway-task-N): <description>`.

## Review Focus

- **Tampered, unissued, or revoked API keys** -> Any unissued `vst_live_*` string or revoked key ID must be rejected with `401 Unauthorized` across `/api/mcp*` and `/api/v1/*`.
- **Pre-parsed Express body on MCP endpoints** -> Global `express.json()` consumes request streams, so `StreamableHTTPServerTransport.handleRequest(req, res, req.body)` and `SSEServerTransport.handlePostMessage(req, res, req.body)` must receive parsed `req.body` (when `POST`) instead of hanging.
- **SSRF protection on remote image URL inspection** -> `POST /api/v1/images/inspect` and `vistaro_inspect_image` must block `localhost`, loopback (`127.0.0.1`, `::1`), cloud metadata (`169.254.169.254`), private RFC1918 CIDRs, and non-HTTP(S) schemes with `400 Bad Request`.
- **Scope enforcement & key-bound credit ownership** -> Read-only keys (`mcp:read`) calling generation/mutation endpoints must receive `403 Forbidden`; generation jobs via `/api/v1/generations` or MCP `vistaro_generate_ai_video` must debit credits from the verified key owner's `userId`, not an unverified request body `userId`.
- **Headless reliability with zero open browser tabs** -> Calling MCP/REST tools (`vistaro_calculate_slices`, `vistaro_slice_storyboard_grid`, `vistaro_plan_motion_video`, `vistaro_suggest_layouts`) with `activeBrowserTabs = 0` must return full lossless outputs without failing on `no_client_connected`.

---

### Task 1: Cryptographic API Key Service & Auth Middleware

**Files:**
- Create: `src/server/apiKeyService.ts`
- Test: `scripts/testMcpGateway.ts`

**Interfaces:**
- Produces:
  - `export type ApiKeyScope = 'mcp:read' | 'mcp:write' | 'slicer:write' | 'generations:write' | 'admin';`
  - `export interface ApiKeyPublicRecord { keyId: string; prefix: string; name: string; userId: string; scopes: ApiKeyScope[]; rateLimitPerMin: number; status: 'active' | 'revoked'; createdAt: string; lastUsedAt: string | null; requestCount: number; }`
  - `export interface ProvisionedApiKey extends ApiKeyPublicRecord { key: string; }`
  - `export class ApiKeyManager`: `createKey(opts)`, `verifyKey(rawKey)`, `listKeys(userId?)`, `revokeKey(keyIdOrRawKey, userId?)`, `checkRateLimit(keyId, limitPerMin)`
  - `export function extractApiKey(req: Request): string | null`
  - `export function createApiKeyAuthMiddleware(keyManager: ApiKeyManager, options?: { requiredScope?: ApiKeyScope; allowPublicDemo?: boolean })`

- [ ] **Step 1: Write failing unit tests for `ApiKeyManager` & auth extraction in `scripts/testMcpGateway.ts`**

Create initial `scripts/testMcpGateway.ts` asserting:
1. `createKey({ name: 'Claude Agent', userId: 'u_123', scopes: ['mcp:read', 'slicer:write'] })` produces a `vst_live_...` string that passes `verifyKey(raw)`.
2. Synthetic/forged `vst_live_00000000000000000000000000000000` fails `verifyKey(...)` (`valid === false`).
3. Calling `revokeKey(created.keyId)` causes subsequent `verifyKey(created.key)` to return `{ valid: false, reason: 'revoked' }`.
4. `listKeys('u_123')` returns `prefix`, never full `key`.
5. Env master key (`new ApiKeyManager({ masterApiKey: 'vst_master_secret_test' })`) validates via timing-safe comparison without being listed in mutable store.
6. Per-key sliding-window rate limiter rejects request `#(limit + 1)` cleanly.

- [ ] **Step 2: Run test script to verify it fails before implementation**

Run: `cd "e:\vistaro\split-pro"; npx.cmd tsx scripts/testMcpGateway.ts`  
Expected: FAIL (`Cannot find module '../src/server/apiKeyService.js'`)

- [ ] **Step 3: Implement `src/server/apiKeyService.ts`**

- Token format: `vst_live_<keyId8>_<payloadB64Url>_<sig16Hex>`, where `payloadB64Url` encodes `{ id, uid, sc, iat }` and `sig16Hex` is truncated HMAC-SHA256 using `signingSecret` (`config.signingSecret || process.env.API_KEY_SECRET || process.env.VISTARO_ADMIN_SECRET || 'dev_vistaro_key_signing_secret_2026'`).
- Store hashed record (`sha256(rawKey)`) in memory (and best-effort local `.vistaro-keys.json` if writable and `persistToDisk: true`, ignoring read-only FS errors for Vercel safety) plus `revokedKeyIds` Set so even signed keys fail verification immediately upon revocation.
- Implement `extractApiKey(req)` supporting `Authorization: Bearer <key>`, `x-api-key`, `x-vistaro-key`, and `req.query.api_key`.
- Implement `createApiKeyAuthMiddleware` returning `401` JSON with `WWW-Authenticate` header on missing/invalid keys, `403` on insufficient scope, `429` with `Retry-After` on rate-limit breach, and attaching `req.agentAuth = { keyId, userId, scopes, isMaster }` on success.

- [ ] **Step 4: Run `scripts/testMcpGateway.ts` & `npm.cmd run lint` to verify Task 1 passes**

Run: `cd "e:\vistaro\split-pro"; npm.cmd run lint && npx.cmd tsx scripts/testMcpGateway.ts`  
Expected: PASS

- [ ] **Step 5: Commit Task 1**

```bash
git add src/server/apiKeyService.ts scripts/testMcpGateway.ts
git commit -m "feat(gateway-task-1): add cryptographic API key service and scope/rate-limit middleware"
```

---

### Task 2: Headless Agent Gateway Engine (Inspector, Lossless Slicer, SVG/ZIP, Motion Planner)

**Files:**
- Create: `src/server/agentGateway.ts`
- Modify: `src/server/gpuWorkerPipeline.ts` (add job record state map + `getJobStatus(jobId)` + sync completed/failed/queued telemetry)
- Test: `scripts/testMcpGateway.ts`

**Interfaces:**
- Consumes: `calculateSlices`, `calculateAutoSplitGrid`, `formatSliceFilename`, `generateSmartSuggestions`, `estimateMemoryUsageMB` (`../lib/imageEngine.js`), `validateSliceCoverage` (`../lib/splitValidation.js`), `CREATOR_PRESETS` (`../lib/presets.js`), `DistributedGpuQueue`, `ProductionCreditManager`, `evaluatePromptSafety`, `sanitizeNegativePrompt`
- Produces:
  - `export interface ImageInspectResult { width: number; height: number; format: 'png' | 'jpeg' | 'webp' | 'svg' | 'unknown'; aspectRatio: string; estimatedRawMemoryMb: number; recommendedLayouts: any[]; }`
  - `export function inspectImageBuffer(buf: Buffer, mimeHint?: string): ImageInspectResult`
  - `export async function inspectImageSource(input: { base64?: string; url?: string; svgContent?: string }): Promise<ImageInspectResult>` (enforces SSRF IP/protocol guard!)
  - `export function calculateSlicesHeadless(args: { width: number; height: number; splitMode?: 'auto' | 'grid' | 'vertical' | 'horizontal' | 'custom'; rows?: number; columns?: number; parts?: number; preset?: string; horizontalGap?: number; verticalGap?: number; outerMargin?: number; namingPrefix?: string; namingPattern?: string; outputFormat?: 'png' | 'jpeg' | 'webp' })`
  - `export async function sliceSvgStoryboardHeadless(args: { svgContent: string; rows?: number; columns?: number; splitMode?: 'grid' | 'vertical' | 'horizontal' | 'auto'; parts?: number; preset?: string; includeZipBase64?: boolean; prefix?: string })`
  - `export function planMotionVideoHeadless(args: { slideCount: number; fps?: number; durationPerSlide?: number; motionPreset?: 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'ken_burns_mix' | 'none'; zoomFactor?: number; aspectRatio?: '16:9' | '9:16' | '1:1' | '4:5' })`
  - `DistributedGpuQueue.getJobStatus(jobId: string)` returning `{ jobId, userId, model, status, progressPercent, stepMessage, outputMediaUrl, error, createdAt, updatedAt }`

- [ ] **Step 1: Add failing tests for headless inspection, SSRF blocking, lossless slicing math, SVG slicing + ZIP, and GPU job status tracking**

Append to `scripts/testMcpGateway.ts`:
- Parse minimal PNG header (`IHDR` 1920x1080) and SVG `viewBox="0 0 1280 720"` cleanly.
- SSRF test: `inspectImageSource({ url: 'http://127.0.0.1:4001/secret.png' })` and `http://169.254.169.254/latest` throw safe error (`Blocked unsafe or private network URL`).
- `calculateSlicesHeadless({ width: 3240, height: 1350, splitMode: 'vertical', parts: 3 })` -> 3 slices each `1080x1350`, `coverageValid === true`.
- `sliceSvgStoryboardHeadless({ svgContent: dummySvg, rows: 2, columns: 2, includeZipBase64: true })` -> 4 SVG panels with adjusted `viewBox` attributes + valid non-empty `zipBase64` (`PK` signature when decoded).
- `planMotionVideoHeadless` clamps out-of-range zoom (`5.0` -> `2.5`, `-1` -> `1.0`) and returns valid slide timeline.
- `gpuQueue.enqueueJob(...)` followed by `gpuQueue.getJobStatus(jobId)` tracks `queued` -> webhook `completed` with `outputMediaUrl`.

- [ ] **Step 2: Run test script to verify it fails**

Run: `cd "e:\vistaro\split-pro"; npx.cmd tsx scripts/testMcpGateway.ts`  
Expected: FAIL

- [ ] **Step 3: Add `getJobStatus` to `src/server/gpuWorkerPipeline.ts` and implement `src/server/agentGateway.ts`**

- In `gpuWorkerPipeline.ts`, keep a `jobRecords` Map recording `{ payload, cost, status, progressPercent, stepMessage, outputMediaUrl, error, createdAt, updatedAt }`, updated on `enqueueJob`, `cancelJob`, and `handleWorkerWebhook`.
- In `agentGateway.ts`:
  - Pure TS binary header decoders for PNG, JPEG (`SOF0/SOF1/SOF2`), WebP (`VP8`, `VP8L`, `VP8X`), and SVG (`viewBox` / `width` / `height`).
  - SSRF URL guard: allow only `http:` / `https:`, use `dns.lookup` (when hostname is not IP literal) + IP range checks rejecting RFC1918 (`10/8`, `172.16/12`, `192.168/16`), loopback (`127/8`, `::1`, `localhost`), link-local (`169.254/16`, `fe80::/10`), and carrier-grade NAT (`100.64/10`), max 5 MB response cap, 5s timeout.
  - Pure SVG `viewBox` slicer generating standalone per-panel `<svg>` documents and packing via `jszip` when requested.
  - Reuse `calculateSlices`, `validateSliceCoverage`, `generateSmartSuggestions`, `CREATOR_PRESETS` directly — no duplicated slicing formulas!

- [ ] **Step 4: Run `npm.cmd run lint` and `npx.cmd tsx scripts/testMcpGateway.ts`**

Expected: PASS

- [ ] **Step 5: Commit Task 2**

```bash
git add src/server/gpuWorkerPipeline.ts src/server/agentGateway.ts scripts/testMcpGateway.ts
git commit -m "feat(gateway-task-2): implement headless image inspector, SSRF guard, slicer, SVG ZIP, and job status tracking"
```

---

### Task 3: Unified MCP Server (Streamable HTTP + Legacy SSE + Studio Browser Relay)

**Files:**
- Create: `src/server/mcpGateway.ts`
- Modify: `mcp-server/tools.ts` (keep local stdio compatible, add AI generation & headless slicer tools)
- Modify: `mcp-server/server.ts` (avoid breaking local CLI)
- Test: `scripts/testMcpGateway.ts`

**Interfaces:**
- Consumes: `ApiKeyManager`, `extractApiKey` (`./apiKeyService.js`), `agentGateway.ts` functions, `DistributedGpuQueue`, `ProductionCreditManager`, `evaluatePromptSafety`, `bridge` / `dispatchToBrowser` (optional live browser bridge fallback cleanly without hard crash if `ws` server not attached)
- Produces:
  - `export function createVistaroMcpServer(deps: McpGatewayDeps, context?: { userId?: string; scopes?: ApiKeyScope[] }): McpServer`
  - `export function mountMcpRoutes(app: Express, deps: McpGatewayDeps)` mounting:
    - `POST /api/mcp`, `GET /api/mcp`, `DELETE /api/mcp` (`StreamableHTTPServerTransport({ sessionIdGenerator: undefined })`)
    - `GET /api/mcp/sse`, `POST /api/mcp/message` (`SSEServerTransport` with parsed `req.body`)

- [ ] **Step 1: Add failing MCP protocol integration tests (Streamable HTTP `initialize`, `tools/list`, `tools/call` + Legacy SSE + Auth checks)**

Assert in `scripts/testMcpGateway.ts`:
- Calling `POST /api/mcp` without API key returns `401 Unauthorized`.
- Calling `POST /api/mcp` with invalid/forged `vst_live_...` returns `401 Unauthorized`.
- Calling `POST /api/mcp?api_key=<validKey>` with JSON-RPC `initialize` + `tools/list` (accepting `application/json, text/event-stream`) succeeds and returns registered Vistaro tools (`vistaro_calculate_slices`, `vistaro_slice_storyboard_grid`, `vistaro_generate_ai_video`, `vistaro_get_generation_status`, `vistaro_get_credits`, etc.).
- Calling `tools/call` for `vistaro_calculate_slices` works with zero connected browser tabs and returns exact 3x(1080x1350) coverage-verified slices.
- Calling `tools/call` for `vistaro_generate_ai_video` with a read-only (`mcp:read`) key returns an MCP tool permission error (`Forbidden: requires generations:write scope`) without debiting credits.

- [ ] **Step 2: Run tests to confirm failure before implementing `mcpGateway.ts`**

Run: `cd "e:\vistaro\split-pro"; npx.cmd tsx scripts/testMcpGateway.ts`  
Expected: FAIL

- [ ] **Step 3: Implement `src/server/mcpGateway.ts` and align `mcp-server/tools.ts`**

- Implement `createVistaroMcpServer` registering:
  - Tools: `vistaro_get_capabilities`, `vistaro_inspect_image`, `vistaro_suggest_layouts`, `vistaro_calculate_slices`, `vistaro_slice_storyboard_grid`, `vistaro_plan_motion_video`, `vistaro_generate_ai_video`, `vistaro_get_generation_status`, `vistaro_cancel_generation`, `vistaro_get_credits`, `vistaro_create_presigned_upload`, `vistaro_browser_dispatch`
  - Resources: `vistaro://presets`, `vistaro://models`, `vistaro://openapi`
  - Prompts: `storyboard_to_carousel`, `storyboard_to_reel`, `webtoon_chapter_splitter`
- Implement `mountMcpRoutes`:
  - Authenticate every request to `/api/mcp*` via `extractApiKey` + `keyManager.verifyKey` + per-key rate limit.
  - On `POST /api/mcp`: create fresh per-request `McpServer` + stateless `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })`, pass `(req, res, req.body)`, clean up on `res.on('close')`.
  - On `GET /api/mcp` and `DELETE /api/mcp`: handle per MCP Streamable HTTP stateless spec cleanly (`405 Method Not Allowed` with proper JSON-RPC error when SSE-less stateless mode is queried, or valid handling via transport).
  - On `GET /api/mcp/sse` + `POST /api/mcp/message`: support legacy SSE sessions cleanly passing `req.body` into `transport.handlePostMessage(req, res, req.body)`.
- Update `mcp-server/tools.ts` to expose clean shared schemas for local stdio MCP (`mcp-server/server.ts`).

- [ ] **Step 4: Run lint and MCP tests (wired after Task 4 mount, or export a helper in test)**

- [ ] **Step 5: Commit Task 3**

```bash
git add src/server/mcpGateway.ts mcp-server/tools.ts
git commit -m "feat(gateway-task-3): build MCP Streamable HTTP and legacy SSE server with headless + studio tools"
```

---

### Task 4: OpenAPI 3.1.0 Spec, Agent Manifest, REST `/api/v1/*`, `/api/keys*` & Legacy Bridge Alignment

**Files:**
- Create: `src/server/openApiGenerator.ts`
- Modify: `src/server/apiServer.ts`
- Modify: `.env.example`
- Modify: `mcp-server/openapi.ts` (re-export / extend unified spec)
- Modify: `mcp-server/remote.ts` (verify keys through `ApiKeyManager`, pass `req.body` to `handlePostMessage`)
- Test: `scripts/testMcpGateway.ts`

**Interfaces:**
- Produces in `src/server/openApiGenerator.ts`:
  - `export function getUnifiedOpenApiSpec(serverUrl: string): Record<string, any>`
  - `export function getAgentManifest(serverUrl: string): Record<string, any>`
- Produces in `src/server/apiServer.ts`:
  - Return object updated: `{ app, creditManager, gpuQueue, apiKeyManager }`
  - Key routes: `POST /api/keys`, `GET /api/keys`, `POST /api/keys/:keyId/revoke`, `DELETE /api/keys/:keyId`
  - Public discovery: `GET /api/openapi.json`, `GET /api/.well-known/ai-plugin.json`, `GET /api/agent-manifest.json`
  - Protected Gateway routes (`/api/v1/*`): `/api/v1/whoami`, `/api/v1/capabilities`, `/api/v1/images/inspect`, `/api/v1/slicer/suggest`, `/api/v1/slicer/calculate`, `/api/v1/slicer/slice-svg`, `/api/v1/motion/plan`, `/api/v1/generations`, `/api/v1/generations/:jobId`, `/api/v1/generations/:jobId/cancel`, `/api/v1/credits`, `/api/v1/uploads/presign`, `/api/v1/tools/execute`

- [ ] **Step 1: Add failing full-stack API Gateway & Key Lifecycle HTTP tests to `scripts/testMcpGateway.ts`**

Assert against ephemeral `createApiServer()` instance:
1. `GET /api/openapi.json` returns `200`, `openapi: '3.1.0'`, securitySchemes (`BearerAuth`, `ApiKeyAuth`), and paths covering `/api/v1/slicer/calculate`, `/api/v1/slicer/slice-svg`, `/api/v1/generations`, `/api/mcp`.
2. `POST /api/keys` returns `201` with `{ key: 'vst_live_...', keyId, prefix, mcpUrl }`.
3. `GET /api/keys?userId=...` never contains the raw secret `key`, only `prefix`.
4. `GET /api/v1/whoami` without key -> `401`; with valid key -> `200` `{ valid: true, userId, credits }`.
5. `POST /api/v1/slicer/slice-svg` with dummy 4-panel storyboard SVG -> `200` with 4 panels & ZIP archive.
6. `POST /api/v1/generations` debits credits from the key's `userId` (`keyRecord.userId`) and rejects spoofed `userId` overrides; `GET /api/v1/generations/:jobId` returns job state; `POST /api/v1/generations/:jobId/cancel` refunds credits cleanly.
7. `POST /api/keys/:keyId/revoke` causes subsequent `GET /api/v1/whoami` and `POST /api/mcp` with that key to fail with `401`.
8. Run all MCP tests from Task 3 end-to-end over HTTP against `createApiServer()`.

- [ ] **Step 2: Implement `src/server/openApiGenerator.ts`, wire everything into `src/server/apiServer.ts`, align `mcp-server/remote.ts` & `.env.example`**

- Ensure CORS in `src/server/apiServer.ts` permits `GET`, `POST`, `PUT`, `DELETE`, `OPTIONS`, headers `Authorization`, `X-API-Key`, `X-Vistaro-Key`, `Content-Type`, `Accept`, `Mcp-Session-Id`, `Last-Event-ID`, `X-Request-Id`, and exposes `Mcp-Session-Id`, `X-Request-Id`.
- Guard `POST /api/keys` / `GET /api/keys` / `revoke` with `keyProvisionGuard`: accepts `x-admin-secret` / signed HMAC admin bearer / Firebase ID token / authenticated active key with `admin` scope in production, while permitting seamless local development provisioning when `NODE_ENV !== 'production'` and `VISTARO_REQUIRE_PROVISION_AUTH !== 'true'`.
- Update `.env.example` with `VISTARO_API_KEY`, `API_KEY_SECRET`, `VISTARO_PUBLIC_DEMO`.

- [ ] **Step 3: Run `npm.cmd run lint`, `npx.cmd tsx scripts/testMcpGateway.ts`, and `npm.cmd run build:api`**

Expected: All assertions PASS and `.vercel/output/functions/api.func/index.js` bundles cleanly!

- [ ] **Step 4: Commit Task 4**

```bash
git add src/server/openApiGenerator.ts src/server/apiServer.ts mcp-server/remote.ts mcp-server/openapi.ts .env.example scripts/testMcpGateway.ts
git commit -m "feat(gateway-task-4): wire MCP, OpenAPI 3.1.0, Key Lifecycle, and REST /api/v1/* gateway endpoints"
```

---

### Task 5: Upgrade Studio Agent Drawer UI (`AgentDrawer.tsx`) + Regression Verification

**Files:**
- Modify: `src/components/AgentDrawer.tsx`
- Modify: `src/lib/seniorTestSuite.ts` and `scripts/runTests.ts` (add gateway/MCP/API-key checks to `npm test`)
- Test: `npm.cmd run lint`, `npm.cmd test`, `npm.cmd run test:gpu`, `npx.cmd tsx scripts/testMcpGateway.ts`, `npm.cmd run build`, `npm.cmd run build:api`

**Interfaces:**
- Consumes: `POST /api/keys`, `POST /api/keys/:keyId/revoke`, `GET /api/v1/whoami`, `/api/mcp`, `/api/openapi.json`
- Produces:
  - Updated **API Key & Endpoints** tab in `AgentDrawer.tsx`:
    - Generates **server-verified** `vst_live_...` key via `POST /api/keys` (syncing to `localStorage` + Firestore fallback) and revokes via `POST /api/keys/:keyId/revoke`.
    - Displays dynamic live **MCP Server URL** (`${window.location.origin}/api/mcp`), optional URL-keyed endpoint (`${window.location.origin}/api/mcp?api_key=...`), and **OpenAPI 3.1.0 URL** (`${window.location.origin}/api/openapi.json`) instead of hardcoded `localhost:3002` or local desktop file paths.
    - Includes a **"Test Live Gateway"** button calling `GET /api/v1/whoami` with the active API key and showing authenticated identity, scopes, and credits.
    - Provides one-click copy configs for **Claude Desktop / Cursor (URL + Stdio)**, **ChatGPT Custom GPT OpenAPI**, and **cURL / Python Agent**.

- [ ] **Step 1: Add gateway & MCP regression tests to `src/lib/seniorTestSuite.ts` and `scripts/runTests.ts`**

Add behavioral assertions in `scripts/runTests.ts` verifying:
- `createApiServer()` exposes `/api/openapi.json`, `/api/mcp`, `/api/keys`, and `/api/v1/whoami`.
- Syntactic bogus `vst_live_` key is rejected (`401`).
- Minted key succeeds across both `GET /api/v1/whoami` and `POST /api/mcp` (`tools/list`), and is rejected after revocation (`401`).

- [ ] **Step 2: Run `npm.cmd test` — verify new test fails before AgentDrawer/wiring (or if wired in Task 4, passes cleanly once completed)**

- [ ] **Step 3: Upgrade `src/components/AgentDrawer.tsx`**

Implement clean dynamic URL detection (`const apiOrigin = import.meta.env.VITE_API_BASE_URL || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000')`), server-backed `POST /api/keys` minting & `POST /api/keys/:keyId/revoke` revocation, MCP Streamable HTTP URL card (`/api/mcp`), and live "Test Connection" button calling `GET /api/v1/whoami`.

- [ ] **Step 4: Full Verification Gate**

Run in order:
1. `npm.cmd run lint` (expect 0 errors)
2. `npm.cmd test` (expect all tests PASS)
3. `npm.cmd run test:gpu` (expect PASS)
4. `npx.cmd tsx scripts/testMcpGateway.ts` (expect PASS)
5. `npm.cmd run build` (expect clean Vite build < 2 MB chunk limits)
6. `npm.cmd run build:api` (expect clean Vercel serverless bundle)

- [ ] **Step 5: Commit Task 5**

```bash
git add src/components/AgentDrawer.tsx src/lib/seniorTestSuite.ts scripts/runTests.ts
git commit -m "feat(gateway-task-5): upgrade AgentDrawer with live MCP URL, real API key provisioning, and gateway verification"
```

---

## Self-Review Checklist
- **Spec coverage:** G1 (`/api/mcp`, `/api/v1/*`, `/api/openapi.json`, `/api/keys`), G2 (Streamable HTTP + Legacy SSE + Stdio), G3 (HMAC + SHA-256 `ApiKeyManager`), G4 (headless inspector, sub-pixel slicer, SVG+ZIP, motion planner, AI video, optional browser relay), G5 (`AgentDrawer.tsx` live UI) — all mapped 1:1 to Tasks 1–5.
- **Type consistency:** `ApiKeyManager`, `ApiKeyScope`, `ProvisionedApiKey`, `DistributedGpuQueue.getJobStatus`, `createApiServer()` return fields match identically across tasks.
- **Review Focus coverage:** Every one of the 5 failure modes has explicit assertions in `scripts/testMcpGateway.ts` and `scripts/runTests.ts`.
