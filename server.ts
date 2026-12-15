import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApp } from './server/app.ts';
import { initializeGeminiModels } from './server/gemini.ts';
import { sanitizeErrorMessage } from './server/pipeline.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = createApp();

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.resolve(__dirname, 'vite.config.js'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Pagiverse server running on http://${HOST}:${PORT}`);
    void initializeGeminiModels().catch((err) => {
      const safeMsg = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
      console.warn('[Gemini Models] Startup model discovery deferred:', safeMsg);
    });
  });
}

startServer().catch((err) => {
  const safeMsg = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
  console.error('Failed to start Pagiverse server:', safeMsg);
  process.exit(1);
});
