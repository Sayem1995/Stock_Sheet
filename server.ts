import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getVoiceAssistantStatus,
  parseVoiceAssistantRequest,
} from './server/voiceAssistantCore.ts';
import { handleAgentAddOrderItem } from './server/agentOrderCore.ts';
import {
  autoRegisterTelegramWebhookInProduction,
  handleTelegramWebhook,
  handleTelegramWebhookSetup,
  startDevTelegramPoller,
} from './server/telegramBotCore.ts';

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

  // Authenticated AI Agent endpoint: adds or updates a catalog item in the live Firestore order
  app.post('/api/agent/add-order-item', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const result = await handleAgentAddOrderItem({
      authHeader: req.headers.authorization,
      body: req.body,
      clientIp,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.status).json(result.body);
  });

  app.all('/api/agent/add-order-item', (_req: Request, res: Response) => {
    res.setHeader('Allow', 'POST');
    res.setHeader('Cache-Control', 'no-store');
    res.status(405).json({
      error: 'METHOD_NOT_ALLOWED',
      message: 'Use POST for /api/agent/add-order-item.',
    });
  });

  // Direct Telegram Bot webhook (verified via X-Telegram-Bot-Api-Secret-Token + user ID allowlist)
  app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rawSecret = req.headers['x-telegram-bot-api-secret-token'];
    const secretHeader =
      typeof rawSecret === 'string'
        ? rawSecret
        : Array.isArray(rawSecret)
          ? rawSecret[0]
          : undefined;
    const result = await handleTelegramWebhook({
      secretHeader,
      body: req.body,
      clientIp,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.status).json(result.body);
  });

  app.all('/api/telegram/webhook', (_req: Request, res: Response) => {
    res.setHeader('Allow', 'POST');
    res.setHeader('Cache-Control', 'no-store');
    res.status(405).json({
      error: 'METHOD_NOT_ALLOWED',
      message: 'Use POST for /api/telegram/webhook.',
    });
  });

  // Authenticated helper to register this server's HTTPS URL as the Telegram Bot webhook
  app.post('/api/telegram/setup', async (req: Request, res: Response) => {
    const rawFwdHost = req.headers['x-forwarded-host'];
    const hostHeader =
      typeof rawFwdHost === 'string'
        ? rawFwdHost.split(',')[0].trim()
        : Array.isArray(rawFwdHost) && rawFwdHost.length > 0
          ? rawFwdHost[0].split(',')[0].trim()
          : req.headers.host;
    const result = await handleTelegramWebhookSetup({
      authHeader: req.headers.authorization,
      hostHeader,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.status).json(result.body);
  });

  app.all('/api/telegram/setup', (_req: Request, res: Response) => {
    res.setHeader('Allow', 'POST');
    res.setHeader('Cache-Control', 'no-store');
    res.status(405).json({
      error: 'METHOD_NOT_ALLOWED',
      message: 'Use POST for /api/telegram/setup.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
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
    if (process.env.NODE_ENV !== 'production') {
      startDevTelegramPoller();
    } else {
      autoRegisterTelegramWebhookInProduction();
    }
  });
}

void startServer();
