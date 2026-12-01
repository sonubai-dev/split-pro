export function getUnifiedOpenApiSpec(serverUrl = 'http://localhost:4001') {
  return {
    openapi: '3.1.0',
    info: {
      title: 'VistaroAI Universal MCP & Agent API Gateway',
      description:
        'Unified REST API Gateway and Model Context Protocol (MCP) automation surface for headless storyboard slicing, sub-pixel layout geometry, Ken Burns motion timelines, and AI video generation.',
      version: '2.0.0',
    },
    servers: [
      {
        url: serverUrl,
        description: 'VistaroAI Gateway Server',
      },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Vistaro API Key issued via POST /api/keys (format: vst_live_...)',
        },
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'Alternative API Key header (X-API-Key or X-Vistaro-Key)',
        },
      },
    },
    security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
    paths: {
      '/api/health': {
        get: {
          operationId: 'getHealth',
          summary: 'Gateway health & queue status',
          security: [],
          responses: {
            '200': { description: 'Healthy status report' },
          },
        },
      },
      '/api/mcp': {
        post: {
          operationId: 'invokeMcpStreamableHttp',
          summary: 'MCP Streamable HTTP JSON-RPC Endpoint',
          description:
            'Connect any MCP client (Claude Desktop, Cursor, Windsurf, Antigravity) using Streamable HTTP transport. Accepts Bearer, X-API-Key, or ?api_key= query authentication.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['jsonrpc', 'method'],
                  properties: {
                    jsonrpc: { type: 'string', enum: ['2.0'] },
                    id: { type: ['string', 'integer', 'null'] },
                    method: { type: 'string', example: 'tools/list' },
                    params: { type: 'object' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'MCP JSON-RPC 2.0 response payload' },
            '401': { description: 'Missing or invalid API key' },
          },
        },
      },
      '/api/mcp/sse': {
        get: {
          operationId: 'connectMcpLegacySse',
          summary: 'Legacy MCP SSE Transport Stream',
          responses: {
            '200': { description: 'Server-Sent Events stream with session message endpoint' },
          },
        },
      },
      '/api/v1/whoami': {
        get: {
          operationId: 'whoAmI',
          summary: 'Verify API Key Identity, Scopes, and Credits',
          responses: {
            '200': { description: 'Authenticated API key identity and credit balance' },
            '401': { description: 'Invalid or revoked API key' },
          },
        },
      },
      '/api/v1/capabilities': {
        get: {
          operationId: 'getCapabilities',
          summary: 'Discover Presets, AI Video Models, and Gateway Limits',
          responses: {
            '200': { description: 'Capability manifest returned successfully' },
          },
        },
      },
      '/api/v1/images/inspect': {
        post: {
          operationId: 'inspectImage',
          summary: 'Inspect Image / SVG Dimensions and Recommended Splits',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    base64: { type: 'string', description: 'Base64 encoded PNG/JPEG/WebP/SVG payload' },
                    url: { type: 'string', description: 'Public HTTPS URL (SSRF-guarded)' },
                    svgContent: { type: 'string', description: 'Raw SVG markup string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Image metadata and recommended presets' },
            '400': { description: 'Invalid input or blocked private/unsafe URL' },
          },
        },
      },
      '/api/v1/slicer/suggest': {
        post: {
          operationId: 'suggestLayouts',
          summary: 'Recommend Optimal Storyboard/Carousel Grids',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['width', 'height'],
                  properties: {
                    width: { type: 'integer', minimum: 1 },
                    height: { type: 'integer', minimum: 1 },
                    intent: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Layout recommendations returned' } },
        },
      },
      '/api/v1/slicer/calculate': {
        post: {
          operationId: 'calculateSlices',
          summary: 'Compute Lossless Sub-Pixel Slice Coordinates & Coverage Audit',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['width', 'height'],
                  properties: {
                    width: { type: 'integer', minimum: 1 },
                    height: { type: 'integer', minimum: 1 },
                    splitMode: { type: 'string', enum: ['grid', 'vertical', 'horizontal', 'custom', 'auto'] },
                    rows: { type: 'integer', minimum: 1, maximum: 20 },
                    columns: { type: 'integer', minimum: 1, maximum: 20 },
                    parts: { type: 'integer', minimum: 1, maximum: 50 },
                    autoOrientation: { type: 'string', enum: ['balanced', 'vertical', 'horizontal'] },
                    preset: { type: 'string' },
                    customVLines: { type: 'array', items: { type: 'integer', minimum: 1 }, maxItems: 50 },
                    customHLines: { type: 'array', items: { type: 'integer', minimum: 1 }, maxItems: 50 },
                    horizontalGap: { type: 'number', minimum: 0 },
                    verticalGap: { type: 'number', minimum: 0 },
                    outerMargin: { type: 'number', minimum: 0 },
                    namingPrefix: { type: 'string' },
                    namingPattern: { type: 'string' },
                    outputFormat: { type: 'string', enum: ['png', 'jpeg', 'webp'] },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Exact pixel slice array and coverage verification' } },
        },
      },
      '/api/v1/slicer/slice-svg': {
        post: {
          operationId: 'sliceSvgStoryboard',
          summary: 'Slice SVG Storyboard into Individual Panels + Optional ZIP Base64',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['svgContent'],
                  properties: {
                    svgContent: { type: 'string' },
                    splitMode: { type: 'string', enum: ['grid', 'vertical', 'horizontal', 'auto'] },
                    rows: { type: 'integer', minimum: 1, maximum: 20 },
                    columns: { type: 'integer', minimum: 1, maximum: 20 },
                    parts: { type: 'integer', minimum: 1, maximum: 20 },
                    preset: { type: 'string' },
                    includeZipBase64: { type: 'boolean' },
                    prefix: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Sliced SVG panels and optional ZIP base64 payload' } },
        },
      },
      '/api/v1/motion/plan': {
        post: {
          operationId: 'planMotionVideo',
          summary: 'Generate Clamped Ken Burns Motion Timeline Specification',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['slideCount'],
                  properties: {
                    slideCount: { type: 'integer', minimum: 1, maximum: 30 },
                    fps: { type: 'integer', minimum: 12, maximum: 60 },
                    durationPerSlide: { type: 'number', minimum: 0.5, maximum: 15 },
                    motionPreset: {
                      type: 'string',
                      enum: ['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'ken_burns_mix', 'none'],
                    },
                    zoomFactor: { type: 'number', minimum: 1.0, maximum: 5.0 },
                    aspectRatio: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:5'] },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Motion video timeline generated' } },
        },
      },
      '/api/v1/generations': {
        post: {
          operationId: 'createAiVideoGeneration',
          summary: 'Enqueue AI Video Generation Job (Scoped to Key Owner)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['prompt'],
                  properties: {
                    prompt: { type: 'string' },
                    negativePrompt: { type: 'string' },
                    model: { type: 'string', enum: ['wan-2.1-ultra', 'hunyuan-video', 'ltx-video-fast'] },
                    durationSeconds: { type: 'integer', enum: [5, 10] },
                    fps: { type: 'integer', minimum: 12, maximum: 60 },
                    seed: { type: 'integer' },
                    resolution: {
                      type: 'object',
                      properties: {
                        width: { type: 'integer' },
                        height: { type: 'integer' },
                      },
                    },
                    cameraMotion: {
                      type: 'object',
                      properties: {
                        type: { type: 'string' },
                        speed: { type: 'number' },
                        intensity: { type: 'number' },
                        curve: { type: 'string' },
                      },
                    },
                    keyframeStorageUrl: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '202': { description: 'Generation job accepted and queued' },
            '402': { description: 'Insufficient credit balance' },
            '422': { description: 'Prompt blocked by safety guard' },
          },
        },
      },
      '/api/v1/generations/{jobId}': {
        get: {
          operationId: 'getAiVideoGenerationStatus',
          summary: 'Get Status of Enqueued AI Video Job',
          parameters: [
            { name: 'jobId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Job status snapshot' },
            '404': { description: 'Job not found' },
          },
        },
      },
      '/api/v1/generations/{jobId}/cancel': {
        post: {
          operationId: 'cancelAiVideoGeneration',
          summary: 'Cancel Active AI Video Job & Refund Credits',
          parameters: [
            { name: 'jobId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Cancelled with credit refund details' } },
        },
      },
      '/api/v1/credits': {
        get: {
          operationId: 'getKeyOwnerCredits',
          summary: 'Get Credit Balance for Authenticated API Key Owner',
          responses: { '200': { description: 'Credit balance returned' } },
        },
      },
      '/api/v1/uploads/presign': {
        post: {
          operationId: 'createPresignedUpload',
          summary: 'Issue Signed Direct-to-Storage Upload Contract',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['fileName', 'mimeType', 'size'],
                  properties: {
                    fileName: { type: 'string' },
                    mimeType: {
                      type: 'string',
                      enum: ['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm'],
                    },
                    size: { type: 'integer', minimum: 1 },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Presigned PUT URL and public asset URL' } },
        },
      },
      '/api/v1/tools/execute': {
        post: {
          operationId: 'executeGatewayTool',
          summary: 'Unified RPC Endpoint for Any Vistaro Gateway or Studio Tool',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['tool'],
                  properties: {
                    tool: { type: 'string', example: 'vistaro_calculate_slices' },
                    args: { type: 'object' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Tool execution payload' } },
        },
      },
    },
  };
}

export function getAgentManifest(serverUrl = 'http://localhost:4001') {
  return {
    schema_version: 'v1',
    name_for_human: 'VistaroAI Studio Gateway',
    name_for_model: 'vistaro_ai',
    description_for_human:
      'Turn storyboards into seamless Instagram carousels, slice comics, plan Ken Burns motion reels, and generate AI video via MCP or REST.',
    description_for_model:
      'Headless and live-studio media gateway for layout suggestion, zero-gap image slicing calculation, SVG storyboard splitting with ZIP packaging, Ken Burns motion planning, and AI video generation.',
    auth: {
      type: 'user_http',
      authorization_type: 'bearer',
      supported_headers: ['Authorization: Bearer vst_live_...', 'X-API-Key', 'X-Vistaro-Key'],
      supported_query_param: '?api_key=vst_live_...',
    },
    endpoints: {
      mcp_streamable_http: `${serverUrl}/api/mcp`,
      mcp_sse: `${serverUrl}/api/mcp/sse`,
      mcp_message: `${serverUrl}/api/mcp/message`,
      openapi: `${serverUrl}/api/openapi.json`,
      rest_base: `${serverUrl}/api/v1`,
      keys: `${serverUrl}/api/keys`,
    },
    capabilities: {
      mcp_transports: ['streamable-http', 'sse'],
      headless_tools: [
        'vistaro_get_capabilities',
        'vistaro_inspect_image',
        'vistaro_suggest_layouts',
        'vistaro_calculate_slices',
        'vistaro_slice_storyboard_grid',
        'vistaro_plan_motion_video',
        'vistaro_generate_ai_video',
        'vistaro_get_generation_status',
        'vistaro_cancel_generation',
        'vistaro_get_credits',
        'vistaro_create_presigned_upload',
        'vistaro_browser_dispatch',
      ],
    },
  };
}
