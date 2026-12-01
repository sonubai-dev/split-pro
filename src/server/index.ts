import os from 'node:os';
import path from 'node:path';
import { createApiServer } from './apiServer.js';

const PORT = parseInt(process.env.API_PORT || '4001', 10);
const keyPersistPath =
  process.env.VISTARO_KEYS_FILE || path.join(os.tmpdir(), 'vistaro-api-keys.json');
const { app } = createApiServer({ keyPersistPath });

app.listen(PORT, () => {
  console.log(`[VistaroAI API] Listening on :${PORT} (MCP: /api/mcp, Gateway: /api/v1, OpenAPI: /api/openapi.json)`);
});
