# VistaroAI Universal MCP Server & Agent API Gateway — Design Specification

**Date:** 2026-12-01  
**Status:** Draft for Review  
**Author:** Antigravity (`superpowers:brainstorming` + `superpowers:writing-plans`)

---

## Intent & Why

AI agents (Claude Desktop, Claude Code, Cursor, Windsurf, Antigravity, ChatGPT Custom GPTs, LangChain, CrewAI, n8n, and custom automation scripts) need a single, reliable way to integrate with VistaroAI either by:
1. **MCP URL** (modern Model Context Protocol **Streamable HTTP** at `/api/mcp` plus legacy SSE at `/api/mcp/sse`), or
2. **API Key** (`Authorization: Bearer vst_live_...`, `X-API-Key`, `X-Vistaro-Key`, or `?api_key=` URL query parameter) over a **Versioned REST API Gateway** (`/api/v1/*`) backed by a complete OpenAPI 3.1.0 schema (`/api/openapi.json`).

### Gaps in the Current System
1. **Two disconnected backends:** `src/server/apiServer.ts` (port `4001`, Vercel `/api/:path*`) handles AI video generation and webhooks but exposes zero MCP or `/api/v1/*` agent routes; `mcp-server/remote.ts` (port `3002`) exposes legacy SSE and workspace REST routes but is **not deployed to Vercel** and has no AI video generation tools.
2. **No headless cloud execution for MCP/REST tools:** Every tool in `mcp-server/tools.ts` fails with `no_client_connected` unless a user has a local browser tab connected over `ws://localhost:3001`.
3. **Outdated MCP transport:** `mcp-server/remote.ts` only implements legacy `SSEServerTransport` (and drops pre-parsed JSON bodies when `express.json()` runs ahead of `handlePostMessage`), missing modern **MCP Streamable HTTP** (`StreamableHTTPServerTransport`).
4. **Insecure API key validation:** `mcp-server/remote.ts` accepts any token matching `/^vst_live_[a-f0-9]{32,}$/i` without verifying issuance or revocation, and `AgentDrawer.tsx` generates keys client-side without syncing to the backend server and still displays stale `:3002` and local Windows path snippets.

---

## Goals

- **G1 (Unified Gateway Routing):** Mount the MCP Server (`/api/mcp`, `/api/mcp/sse`, `/api/mcp/message`), Discovery Manifests (`/api/openapi.json`, `/api/.well-known/ai-plugin.json`), Key Lifecycle API (`/api/keys*`), and REST Agent Gateway (`/api/v1/*`) directly inside `createApiServer()` (`src/server/apiServer.ts` + `api/index.ts`), so Vite (`:3000/api/*`), Express (`:4001/api/*`), and Vercel (`/api/*`) share one unified backend.
- **G2 (Modern MCP Streamable HTTP + Legacy SSE + Stdio):** Support modern MCP Streamable HTTP (`POST`/`GET`/`DELETE /api/mcp` in stateless mode for serverless reliability) alongside legacy SSE (`/api/mcp/sse` + `/api/mcp/message`) and local CLI stdio (`mcp-server/server.ts`).
- **G3 (Real Cryptographic API Keys):** Replace regex-only key acceptance with `ApiKeyManager` (`src/server/apiKeyService.ts`): keys prefixed `vst_live_` with HMAC-verifiable payload + SHA-256 hash indexing, scope enforcement, per-key sliding-window rate limits, request telemetry, instant revocation, and `VISTARO_API_KEY` env master support.
- **G4 (Dual Execution — Headless + Live Studio Bridge):** Every core capability runs **100% headlessly** inside the API gateway/MCP server without needing an open browser (image metadata inspection from PNG/JPEG/WebP/SVG buffers, pure sub-pixel grid/layout calculation, SVG storyboard slicing + ZIP bundling, Ken Burns motion timeline planning, AI video generation, upload presigning, credits/telemetry). Live browser canvas control remains available seamlessly via optional browser bridge dispatch (`vistaro_browser_dispatch`).
- **G5 (Self-Serve Studio UI):** Upgrade `AgentDrawer.tsx` to mint/list/revoke server-verified API keys, copy dynamic deployment URLs (`${origin}/api/mcp`, `${origin}/api/mcp?api_key=...`, `${origin}/api/openapi.json`), generate ready-to-paste configs for Claude, Cursor, ChatGPT, and cURL/Python, and run a live gateway connection check.

## Non-Goals

- **NG1:** Bundling heavy native C++ imaging libraries (`sharp`, `canvas`, `ffmpeg-static`) that exceed Vercel's 50 MB serverless limit. Image header parsing, lossless slice coordinate math, SVG storyboard panel extraction, and ZIP archiving (`jszip`) run cleanly in pure Node/TypeScript.
- **NG2:** Replacing Firebase Auth user login UX or existing `/api/generations*` / webhook routes (all existing contracts remain 100% backwards-compatible).

## Anti-Goals

- Never accept unissued arbitrary strings matching `vst_live_*` in the API Gateway or MCP server.
- Never allow raw API keys to be returned again after initial creation (`GET /api/keys` returns masked prefixes only).
- Never break the client-side zero-cloud Slicer & Motion Video Studio workflow or `window.VistaroAI` tool surface.

---

## Approaches Considered

### A. Unified MCP + REST API Gateway inside `src/server/apiServer.ts` *(Recommended — Selected)*
Integrate the MCP Streamable HTTP transport, legacy SSE transport, API key service, OpenAPI 3.1.0 generator, and `/api/v1/*` REST routes directly inside `src/server/apiServer.ts` (bundled by `api/index.ts` for Vercel, served locally on `:4001`, proxied by Vite `:3000/api/*`). Share the exact same tool definitions and `ApiKeyManager` with `mcp-server/server.ts` / `mcp-server/remote.ts`.
- **Trade-offs:** Keeps single deployment (`vercel deploy`), zero extra infrastructure, zero cross-service latency, works both locally and in production. Requires careful serverless stateless handling for Streamable HTTP (`sessionIdGenerator: undefined`) and HMAC-verifiable API keys across lambda cold starts.

### B. Keep `mcp-server/remote.ts` as a separate service on port `3002`
Upgrade `mcp-server/remote.ts` independently and proxy `/api/v1/*` calls to `:4001`.
- **Trade-offs:** Requires deploying two separate backend hosts, managing cross-origin auth, and fails Vercel's single-deployment model (`vercel.json` only routes `/api/:path*` to `api/index.ts`).

### C. API Gateway REST only (drop MCP URL support)
Only build `/api/v1/*` REST endpoints and skip native MCP Streamable HTTP.
- **Trade-offs:** Forces every Claude/Cursor/Antigravity user to write custom glue code instead of pasting one MCP URL directly. Violates user requirement to integrate any agent via MCP URL or API key.

---

## Architecture After This Change

```
External AI Agents
├── Claude Desktop / Claude Code / Cursor / Windsurf / Antigravity
│     ├── Streamable HTTP MCP: POST|GET|DELETE /api/mcp  (+ ?api_key= or Bearer/X-API-Key)
│     ├── Legacy SSE MCP:      GET /api/mcp/sse + POST /api/mcp/message
│     └── Local Stdio MCP:     mcp-server/server.ts
├── ChatGPT Custom GPT Actions / LangChain / CrewAI / n8n / curl
│     ├── OpenAPI 3.1.0 Spec:  GET /api/openapi.json
│     ├── Agent Manifest:      GET /api/.well-known/ai-plugin.json
│     └── REST Gateway:        /api/v1/*  (Bearer / X-API-Key)
│
▼
Unified Express Gateway (src/server/apiServer.ts ← api/index.ts on Vercel | :4001 local)
├── apiKeyService.ts       (HMAC-signed + SHA-256 indexed vst_live_* keys, revoke, scopes, quota)
├── agentGateway.ts        (Headless image inspector, sub-pixel slicer, SVG slicer+ZIP, motion planner, AI gen bridge)
├── mcpGateway.ts          (McpServer registry + StreamableHTTPServerTransport + SSEServerTransport)
├── openApiGenerator.ts    (Unified OpenAPI 3.1.0 JSON spec covering /api/v1/* + /api/generations*)
└── Existing Core          (DistributedGpuQueue, ProductionCreditManager, PromptSafetyGuard, Telemetry)
│
▼ (Optional Live Tab Relay)
VistaroBridge (ws://localhost:3001) ← Browser Studio Tab (window.VistaroAI)
```

---

## Endpoint & MCP Surface Summary

### Authentication & Key Lifecycle
- `POST /api/keys` — Provision new API key (`name`, `userId`, `scopes`, `rateLimitPerMin`) -> returns `{ key (shown once), prefix, keyId, userId, scopes, mcpUrl, openApiUrl }`
- `GET /api/keys` — List masked active/revoked keys for a user (`keyId`, `prefix`, `name`, `status`, `requestCount`, `rateLimitPerMin`)
- `POST /api/keys/:keyId/revoke` & `DELETE /api/keys/:keyId` — Immediately revoke key
- `GET /api/v1/whoami` — Authenticated identity, scopes, credits, rate-limit info

### Public Discovery
- `GET /api/openapi.json` — OpenAPI 3.1.0 spec (BearerAuth + ApiKeyAuth schemes)
- `GET /api/.well-known/ai-plugin.json` & `GET /api/agent-manifest.json` — Agent discovery JSON

### Model Context Protocol (Authenticated via Bearer / X-API-Key / X-Vistaro-Key / `?api_key=`)
- `POST /api/mcp`, `GET /api/mcp`, `DELETE /api/mcp` — Streamable HTTP MCP endpoint
- `GET /api/mcp/sse`, `POST /api/mcp/message` — Legacy SSE MCP endpoints

### REST Agent API Gateway (Authenticated `/api/v1/*`)
- `GET /api/v1/capabilities` — Supported tools, presets, models, limits
- `POST /api/v1/images/inspect` — Inspect image dimensions, format, aspect ratio, memory estimate (PNG/JPEG/WebP/SVG base64 or URL)
- `POST /api/v1/slicer/suggest` — Compute recommended layouts for width/height/intent
- `POST /api/v1/slicer/calculate` — Compute exact lossless sub-pixel slice geometry & filenames + mathematical coverage audit
- `POST /api/v1/slicer/slice-svg` — Slice SVG storyboard into individual SVG panels (+ optional base64 ZIP bundle)
- `POST /api/v1/motion/plan` — Build validated Ken Burns camera-motion timeline spec
- `POST /api/v1/generations` — Submit AI video generation job (PromptSafetyGuard + credit debit under key owner `userId`)
- `GET /api/v1/generations/:jobId` — Query generation job state
- `POST /api/v1/generations/:jobId/cancel` — Cancel job & refund credits
- `GET /api/v1/credits` — Get authenticated key owner's credit balance
- `POST /api/v1/uploads/presign` — Issue direct-to-storage presigned upload contract
- `POST /api/v1/tools/execute` — Unified MCP/Agent tool RPC endpoint (`{ tool, args }`)

---

## Builder Calls

| # | Decision | Rationale |
|---|---|---|
| B1 | Stateless `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })` per POST `/api/mcp` | Guarantees MCP works cleanly across Vercel Serverless invocations without sticky sessions, while still allowing SSE response streaming within each call. |
| B2 | Signed verifiable token format `vst_live_<id8>_<rand24>_<hmac16>` | Survives Vercel cold starts without needing an external database for every verification lookup, while supporting local SHA-256 index + in-memory revocation list + `VISTARO_API_KEY` env override. |
| B3 | Zero native C++ dependencies (`jszip` + pure TS binary header parsers + SVG `viewBox` slicing) | Keeps `npm run build:api` esbuild bundle lightweight (~1–2 MB, well under Vercel's 50 MB limit) and prevents platform binary mismatches on Windows/Linux. |
| B4 | Support auth via header OR `?api_key=` on `/api/mcp*` | Allows both header-capable clients (Cursor, custom agents, curl) and URL-only MCP/webhook connectors to authenticate with zero friction. |
