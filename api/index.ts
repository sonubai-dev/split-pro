import { createApiServer } from '../src/server/apiServer.js';

// Vercel Serverless Function handler
// Vercel Node.js runtime accepts an Express app as the default export
const { app } = createApiServer();

export default app;
