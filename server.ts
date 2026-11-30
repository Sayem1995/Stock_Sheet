import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getVoiceAssistantStatus,
  parseVoiceAssistantRequest,
} from './server/voiceAssistantCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));
  app.use((err: Error & { status?: number }, _req: Request, res: Response, next: (e?: unknown) => void) => {
    if (err && typeof err.status === 'number' && err.status >= 400 && err.status < 500) {
      res.status(err.status).json({
        error: 'INVALID_REQUEST_BODY',
        message: 'Invalid or oversized request payload.',
      });
      return;
    }
    next(err);
  });

  // Public status check (boolean only — never reveals any secret value)
  app.get('/api/voice-assistant/status', (_req: Request, res: Response) => {
    const result = getVoiceAssistantStatus();
    res.status(result.status).json(result.body);
  });

  // Server-side DeepSeek + fuzzy partial search proxy: searches EXISTING catalog only
  app.post('/api/voice-assistant/parse', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const result = await parseVoiceAssistantRequest(req.body, clientIp);
    res.status(result.status).json(result.body);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StockSheet server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
