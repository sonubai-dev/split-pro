import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { calculateAutoSplitGrid, calculateSlices } from '../src/lib/imageEngine.js';
import { calculateTotalDuration, resolveSlideMotion } from '../src/video/videoEngine.js';
import { DEFAULT_SETTINGS } from '../src/hooks/useEditorHistory.js';
import { EditorSettings, SplitMode } from '../src/types.js';
import { SlideMotion } from '../src/video/types.js';

const DEFAULT_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'beaming-grid-c07pf';
const DEFAULT_DATABASE_ID =
  process.env.FIREBASE_DATABASE_ID || 'ai-studio-amplifybyvistaro-359c75d5-2ac4-4bbe-a481-ca856aec7b72';

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

interface FirestoreContext {
  db: any;
  uid: string | null;
  mode: 'firestore' | 'local-offline';
}

async function initFirestoreContext(): Promise<FirestoreContext> {
  const serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (!serviceAccountPath && !serviceAccountJson) {
    return { db: null, uid: process.env.VISTARO_UID || null, mode: 'local-offline' };
  }

  try {
    const adminMod: any = await import('firebase-admin');
    const admin = adminMod.default || adminMod;
    if (!admin.apps?.length) {
      let credential;
      if (serviceAccountJson) {
        credential = admin.credential.cert(JSON.parse(serviceAccountJson));
      } else if (serviceAccountPath && fs.existsSync(path.resolve(serviceAccountPath))) {
        const raw = JSON.parse(fs.readFileSync(path.resolve(serviceAccountPath), 'utf8'));
        credential = admin.credential.cert(raw);
      }
      if (!credential) {
        return { db: null, uid: process.env.VISTARO_UID || null, mode: 'local-offline' };
      }
      admin.initializeApp({
        credential,
        projectId: DEFAULT_PROJECT_ID,
      });
    }

    const firestoreMod: any = await import('firebase-admin/firestore');
    const db = firestoreMod.getFirestore(admin.app(), DEFAULT_DATABASE_ID);

    // Resolve uid from VISTARO_API_KEY via collectionGroup('apiKeys') if provided
    let resolvedUid = process.env.VISTARO_UID || null;
    const rawKey = process.env.VISTARO_API_KEY;
    if (rawKey) {
      const keyHash = hashApiKey(rawKey);
      const snap = await db
        .collectionGroup('apiKeys')
        .where('keyHash', '==', keyHash)
        .where('active', '==', true)
        .limit(1)
        .get();
      if (!snap.empty) {
        const docSnap = snap.docs[0];
        // Path is users/{uid}/apiKeys/{keyId}
        const parentUserRef = docSnap.ref.parent.parent;
        if (parentUserRef) {
          resolvedUid = parentUserRef.id;
        }
      } else {
        throw new Error('Invalid or revoked VISTARO_API_KEY.');
      }
    }

    return { db, uid: resolvedUid, mode: 'firestore' };
  } catch (err) {
    if (err instanceof Error && err.message.includes('VISTARO_API_KEY')) {
      throw err;
    }
    return { db: null, uid: process.env.VISTARO_UID || null, mode: 'local-offline' };
  }
}

function validateApiKeyFormat(rawKey: string | undefined): { valid: boolean; reason?: string } {
  if (!rawKey) return { valid: true };
  if (!rawKey.startsWith('vst_live_') || rawKey.length < 24) {
    return { valid: false, reason: 'VISTARO_API_KEY must start with vst_live_ and be at least 24 characters.' };
  }
  return { valid: true };
}

export function createVistaroMcpServer(getContext: () => Promise<FirestoreContext>) {
  const server = new McpServer({
    name: 'vistaro-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'vistaro_status',
    {
      title: 'VistaroAI Connection & Auth Status',
      description: 'Check MCP server health, Firebase project/database target, and API key auth status.',
      inputSchema: {},
    },
    async () => {
      const keyCheck = validateApiKeyFormat(process.env.VISTARO_API_KEY);
      if (!keyCheck.valid) {
        return {
          isError: true,
          content: [{ type: 'text', text: keyCheck.reason || 'Invalid API key format.' }],
        };
      }
      const ctx = await getContext();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                status: 'ok',
                mode: ctx.mode,
                projectId: DEFAULT_PROJECT_ID,
                databaseId: DEFAULT_DATABASE_ID,
                authenticatedUid: ctx.uid,
                apiKeyConfigured: Boolean(process.env.VISTARO_API_KEY),
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    'vistaro_calculate_slices',
    {
      title: 'Calculate Storyboard Panel Slices',
      description:
        'Compute exact pixel bounding boxes (x, y, width, height) for splitting a storyboard, carousel, or manga grid.',
      inputSchema: {
        imageWidth: z.number().int().min(16).max(32768),
        imageHeight: z.number().int().min(16).max(32768),
        splitMode: z.enum(['auto', 'grid', 'vertical', 'horizontal', 'custom']).default('grid'),
        rows: z.number().int().min(1).max(20).optional(),
        columns: z.number().int().min(1).max(20).optional(),
        autoParts: z.number().int().min(1).max(100).optional(),
        autoOrientation: z.enum(['balanced', 'vertical', 'horizontal']).optional(),
        panelOrder: z.enum(['row-by-row', 'col-by-col', 'snake']).optional(),
      },
    },
    async (args) => {
      const rows = args.rows ?? 3;
      const columns = args.columns ?? 3;
      const autoGrid =
        args.splitMode === 'auto'
          ? calculateAutoSplitGrid(
              args.imageWidth,
              args.imageHeight,
              args.autoParts ?? 9,
              args.autoOrientation ?? 'balanced'
            )
          : { rows, cols: columns };

      const settings: EditorSettings = {
        ...DEFAULT_SETTINGS,
        splitMode: args.splitMode as SplitMode,
        rows: autoGrid.rows,
        columns: autoGrid.cols,
        autoPartsCount: args.autoParts ?? DEFAULT_SETTINGS.autoPartsCount,
        autoOrientation: args.autoOrientation ?? DEFAULT_SETTINGS.autoOrientation,
        panelOrder: args.panelOrder ?? DEFAULT_SETTINGS.panelOrder,
      };

      const slices = calculateSlices(args.imageWidth, args.imageHeight, settings);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                grid: autoGrid,
                totalPanels: slices.length,
                slices: slices.map((s) => ({
                  index: s.index,
                  row: s.row,
                  col: s.col,
                  x: s.sourceX,
                  y: s.sourceY,
                  width: s.sourceWidth,
                  height: s.sourceHeight,
                  filename: s.filename,
                })),
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    'vistaro_create_motion_draft',
    {
      title: 'Create Motion Video Studio Draft',
      description:
        'Create or update a Motion Video Studio reel draft in Firestore (visible when signed in) and return computed timeline duration.',
      inputSchema: {
        draftId: z.string().min(1).max(128).default('latest_motion_draft'),
        title: z.string().min(1).max(160).default('AI Automated Reel'),
        aspectRatio: z.enum(['9:16', '1:1', '16:9']).default('9:16'),
        resolution: z.enum(['720p', '1080p']).default('1080p'),
        fps: z.union([z.literal(24), z.literal(30)]).default(30),
        durationPerSlide: z.number().min(1).max(10).default(3),
        transition: z.enum(['none', 'fade', 'slide', 'zoom', 'wipe']).default('fade'),
        slides: z
          .array(
            z.object({
              id: z.string().min(1),
              name: z.string().min(1),
              width: z.number().int().min(16).default(1080),
              height: z.number().int().min(16).default(1920),
              motion: z
                .enum([
                  'none',
                  'zoom_in',
                  'zoom_out',
                  'pan_left',
                  'pan_right',
                  'pan_up',
                  'pan_down',
                  'push_in',
                  'push_back',
                  'slide_left',
                  'slide_right',
                  'parallax_left',
                  'parallax_right',
                  'handheld_walk_in',
                  'handheld_walk_back',
                  'handheld_pan_left',
                  'handheld_pan_right',
                  'handheld_float',
                  'orbit_left',
                  'orbit_right',
                  'crash_zoom_in',
                  'random',
                ])
                .default('handheld_walk_in'),
              captionText: z.string().max(120).optional(),
            })
          )
          .min(1)
          .max(50),
      },
    },
    async (args) => {
      const ctx = await getContext();
      const resolvedSlides = args.slides.map((s, idx) => ({
        ...s,
        included: true,
        motion: resolveSlideMotion(s.motion as SlideMotion, idx),
      }));

      const totalDurationSec = calculateTotalDuration({
        aspectRatio: args.aspectRatio,
        resolution: args.resolution,
        fps: args.fps,
        durationPerSlide: args.durationPerSlide,
        motionDefault: 'push_in',
        transition: args.transition,
        transitionDuration: 0.4,
        easing: 'ease-in-out',
        fitMode: 'cover',
        slides: resolvedSlides.map((s, idx) => ({
          id: s.id,
          panelIndex: idx,
          included: true,
          motion: s.motion,
        })),
      });

      const payload = {
        id: args.draftId,
        version: 1,
        savedAt: Date.now(),
        title: args.title,
        settings: {
          aspectRatio: args.aspectRatio,
          resolution: args.resolution,
          fps: args.fps,
          durationPerSlide: args.durationPerSlide,
          motionDefault: 'push_in',
          transition: args.transition,
          transitionDuration: 0.4,
          easing: 'ease-in-out',
          fitMode: 'cover',
        },
        slides: resolvedSlides,
      };

      let persistedToFirestore = false;
      if (ctx.mode === 'firestore' && ctx.db && ctx.uid) {
        const firestoreMod: any = await import('firebase-admin/firestore');
        await ctx.db
          .collection('users')
          .doc(ctx.uid)
          .collection('drafts')
          .doc(args.draftId)
          .set({
            ...payload,
            updatedAt: firestoreMod.FieldValue.serverTimestamp(),
          });
        persistedToFirestore = true;
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                ok: true,
                persistedToFirestore,
                uid: ctx.uid,
                draftId: args.draftId,
                slideCount: resolvedSlides.length,
                totalDurationSec: Number(totalDurationSec.toFixed(2)),
                draft: payload,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    'vistaro_list_exports',
    {
      title: 'List Recent Cloud Exports',
      description: 'Fetch recent export records for the authenticated VistaroAI user from Firestore.',
      inputSchema: {
        limit: z.number().int().min(1).max(30).default(10),
      },
    },
    async (args) => {
      const ctx = await getContext();
      if (ctx.mode !== 'firestore' || !ctx.db || !ctx.uid) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  mode: ctx.mode,
                  exports: [],
                  note: 'Set GOOGLE_APPLICATION_CREDENTIALS + VISTARO_API_KEY (or VISTARO_UID) to query Firestore exports.',
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const snap = await ctx.db
        .collection('users')
        .doc(ctx.uid)
        .collection('exports')
        .orderBy('timestamp', 'desc')
        .limit(args.limit)
        .get();

      const exports = snap.docs.map((d: any) => d.data());
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ uid: ctx.uid, count: exports.length, exports }, null, 2),
          },
        ],
      };
    }
  );

  return server;
}

// Run stdio server only when executed directly as CLI entry point
const isDirectRun =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.replace(/\\/g, '/').endsWith('mcp-server/index.ts');

if (isDirectRun) {
  let cachedContext: Promise<FirestoreContext> | null = null;
  const getContext = () => {
    if (!cachedContext) cachedContext = initFirestoreContext();
    return cachedContext;
  };

  const server = createVistaroMcpServer(getContext);
  const transport = new StdioServerTransport();
  server.connect(transport).catch((err) => {
    console.error('Vistaro MCP server failed to start:', err);
    process.exit(1);
  });
}
