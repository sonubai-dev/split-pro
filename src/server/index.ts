import { createApiServer } from './apiServer.js';

const PORT = parseInt(process.env.API_PORT || '4001', 10);
const { app } = createApiServer();

app.listen(PORT, () => {
  console.log(`[VistaroAI API] Listening on :${PORT}`);
});
