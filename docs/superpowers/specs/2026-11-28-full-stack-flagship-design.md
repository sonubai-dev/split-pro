# VistaroAI – Full-Stack Flagship Integration Design

**Date:** 2026-11-28  
**Status:** Awaiting approval  
**Author:** Antigravity (superpowers:brainstorming)

---

## Intent & Why

VistaroAI already has three strong building blocks that live in separate silos today:

1. **Client Studios** – Precision Image Slicer (8K, batch ZIP, WebMCP agent tools), Motion Video Studio (Ken Burns, WebCodecs MP4), and the new Generative AI Studio UI.
2. **Backend Pipeline** – Express API server (`src/server/apiServer.ts`) with HMAC-secured GPU webhooks, credit manager, SSE job-progress streaming, rate limiting, and prompt safety guard.
3. **Firebase layer** – Auth (Google + email), Firestore customer DB, Admin Console, export tracking.

These three exist in isolation. The Generative AI Studio simulates GPU inference inside the browser with `setTimeout` loops; the backend server exists but nothing connects it to the UI; generated AI assets cannot flow into the Slicer or Motion Studio; and `vercel.json` has no API route so the Express server is never deployed.

**Goal:** Wire everything into one coherent, production-deployable product where a user can generate a video clip with real (or staged) AI, then immediately slice the keyframes through the Slicer and animate them in Motion Studio—with live SSE progress, Firebase-authenticated credit balances, and a clean CI/CD path to Vercel.

---

## Goals

- **G1:** Connect `GenerativeAiStudio` to the Express backend via real `fetch` calls to `/api/generate`, `/api/jobs/:id` SSE stream, and `/api/jobs/:id/cancel`.
- **G2:** Replace the `setTimeout` simulation in `queueEngine.ts` with a thin adapter that delegates to the API; keep the simulation as a fallback when the server is unreachable (offline mode).
- **G3:** Bridge gen-studio output → Slicer: a generated video's poster/thumbnail frame is usable as an input image in the Slicer without leaving the app.
- **G4:** Bridge gen-studio output → Motion Studio: a completed gen-studio job can be opened directly in Motion Video Studio.
- **G5:** Deploy the Express server as a Vercel Serverless Function (or Fluid Compute endpoint) so the whole product ships as one `vercel deploy`.
- **G6:** Sync credits to Firestore (not just `localStorage`) for authenticated users so balance survives tab changes and devices.
- **G7:** Lock down config: move all secrets and service URLs to Vercel environment variables; harden CORS to the production domain.
- **G8:** Expand the test suite to cover the new integration paths (API adapter, SSE parsing, Firestore credit sync).
- **G9:** `npm run build` and `vercel build` pass clean with zero TypeScript errors.

## Non-Goals

- **NG1:** Real GPU inference provider integration (Modal, RunPod, Fal) — the backend contract is ready; wiring a live provider is a separate task requiring provider API keys and billing.
- **NG2:** Stripe payment / credit purchase flow — the credit top-up stubs exist; a real checkout page is out of scope here.
- **NG3:** Mobile-native PWA redesign — the UI is already responsive; a dedicated mobile pass is deferred.

## Anti-Goals

- Do not break the **zero-cloud, 100% local** guarantee of the Slicer and Motion Studio. AI-generated assets join the local pipeline; nothing exfiltrates image data to a third party.
- Do not force authentication for the Slicer or Motion Studio. Auth remains optional (suspended-account block only), consistent with current behaviour.

---

## Constraints

- TypeScript strict must stay clean (`tsc --noEmit`).
- All 10 existing unit tests must keep passing.
- The client bundle must stay below 2 MB (currently achieved via lazy loading).
- The Vercel free tier limit for Serverless Functions is 50 MB; the Express server must be bundled with `esbuild` to stay under that.
- Firebase credentials stay in `.env.local` / Vercel env vars — never committed.
- The existing `window.VistaroAI` / WebMCP agent tool surface must remain stable (no breaking changes to tool names or signatures).

---

## Approaches Considered

### A. Vercel Serverless Function wrapper around Express *(Recommended — picked)*
Wrap `createApiServer()` in a Vercel Function handler (`api/index.ts`) using `@vercel/node`. Add `"rewrites"` in `vercel.json` to proxy `/api/**` to the function. Bundle with `esbuild` in the existing `build` script. The client calls `fetch('/api/…')` with no CORS complexity in production; in Vite dev mode a proxy config forwards to `localhost:4001`.

**Trade-offs:** Adds an `api/` directory and a small esbuild step; function cold starts ≤ 500 ms. Best long-term fit because it ships everything in one `vercel deploy`.

### B. Separate Vercel project / microservice
Run the Express server as a separate Vercel project with its own domain. The client calls `https://api.vistaroai.online/…`.

**Trade-offs:** Requires separate CORS config, two `vercel deploy` commands, and cross-origin credential passing. More complex than needed.

### C. Keep simulation only, skip backend wiring
Leave `queueEngine.ts` as a pure client-side simulation and skip the Express server.

**Trade-offs:** Throws away all the work already done in `src/server/` and blocks any path to real GPU inference. Ruled out.

---

## Architecture After This Change

```
Browser (React 19 + Vite)
├── LandingPage / Dashboard / AppHeader  (unchanged)
├── EditorWorkspace / MotionVideoStudio  (unchanged, local-only)
├── GenerativeAiStudio
│    ├── GenerativeQueueEngine (refactored)
│    │    ├── [online] → fetch /api/generate → SSE /api/jobs/:id/stream
│    │    └── [offline fallback] → current setTimeout simulation
│    ├── Credit display ← Firestore (authenticated) | localStorage (anon)
│    └── "Open in Slicer" / "Open in Motion Studio" buttons on completed jobs
└── window.VistaroAI (agent tools — unchanged)

Vercel (single deployment)
├── dist/            ← Vite static build
└── api/index.ts     ← esbuild-bundled Express server
     ├── POST /api/generate         (submit job, debit credits)
     ├── GET  /api/jobs/:id/stream  (SSE progress)
     ├── POST /api/jobs/:id/cancel  (refund credits)
     ├── POST /api/billing/webhook  (Stripe/Polar credit grant, HMAC)
     ├── POST /api/gpu/webhook      (GPU worker callback, HMAC)
     └── GET  /api/health           (uptime + metrics)

Firebase
├── Auth (Google + email) — unchanged
└── Firestore
     ├── customers/{uid}  — now also stores credits field
     └── exports/{uid}/*  — unchanged
```

---

## What Gets Built — Detail

### Phase 1 — Vercel API Function + Dev Proxy (G5, G7)
1. `api/index.ts` — thin Vercel handler wrapping `createApiServer()`.
2. `vite.config.ts` — add `server.proxy['/api']` → `http://localhost:4001`.
3. `vercel.json` — add `/api/:path*` rewrite rule before the SPA catch-all.
4. `package.json` — add `"server:dev": "tsx src/server/index.ts"` and `"build:api": "esbuild api/index.ts …"` scripts.
5. `.env.example` — document `GPU_WEBHOOK_SECRET`, `BILLING_WEBHOOK_SECRET`, `ALLOWED_ORIGINS`.

### Phase 2 — API-Connected Queue Engine (G1, G2)
6. `src/services/queueEngine.ts` — add `setApiBaseUrl(url)` and `setOnlineMode(bool)`; replace `processNextInQueue` with a real `fetch('/api/generate')` + `EventSource('/api/jobs/:id/stream')` path; keep simulation behind `!online` flag; add `AbortController` for cancellation.
7. `src/components/GenerativeAiStudio.tsx` — connect to `setOnlineMode`; show a "Simulation mode" badge when offline.

### Phase 3 — Firestore Credit Sync (G6)
8. `src/lib/firebase.ts` — add `getUserCredits(uid)`, `setUserCredits(uid, n)`, `incrementUserCredits(uid, delta)`.
9. `src/services/queueEngine.ts` — on credit debit/refund, sync to Firestore if authenticated; read from Firestore on init if authenticated.

### Phase 4 — Cross-Studio Handoff (G3, G4)
10. `src/components/GenerativeAiStudio.tsx` — on job `completed`, show two action buttons: **"Slice Frames"** (extracts poster frame as a Blob, calls `loadImageFromFile` via `onImageForSlicer` callback) and **"Open in Motion Studio"** (passes `outputVideoUrl` via `onVideoForMotionStudio` callback).
11. `src/App.tsx` — wire `onImageForSlicer` and `onVideoForMotionStudio` props; navigate to the target view automatically.

### Phase 5 — Test Expansion (G8) + Build Validation (G9)
12. `src/lib/seniorTestSuite.ts` — add tests: API adapter offline fallback, SSE event parsing, Firestore credit round-trip (mocked), cross-studio handoff prop contracts.
13. Run `npm run build` + `npm run test` + `npm run lint` clean.

---

## Builder Calls (decisions I make, for your review)

| # | Call | Reason |
|---|------|--------|
| B1 | Simulation mode stays permanently available as a fallback | Keeps the app usable without a running server (e.g. `vercel dev` without `server:dev`). |
| B2 | Credits are stored in `customers/{uid}.credits` in Firestore | Re-uses the existing customer document; avoids a new collection. |
| B3 | Cross-studio handoff uses poster-frame extraction (draw first video frame to Canvas) | Zero extra server round-trips; works with both real video URLs and the local `Blob` URLs the simulation produces. |
| B4 | API function is bundled with `esbuild` to a single CJS file | Vercel Node.js runtime requires CJS or ESM; bundling avoids `node_modules` size issues in the function. |
| B5 | `vite.config.ts` proxy only active in `dev` mode | Production uses the Vercel rewrite; no code change needed per environment. |

---

## Open Questions for You

None — the conversation and existing code settle everything needed to build this. If you see something wrong in the builder calls above, now is the time to flag it.

---

## Next Step

After you approve this doc, the next step is `superpowers:writing-plans` to break this into an ordered task list, followed by implementation.
