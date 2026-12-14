import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleTelegramWebhookSetup } from '../../server/telegramBotCore.ts';

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function getHeader(req: IncomingMessage, name: string): string | undefined {
  const raw = req.headers[name];
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && raw.length > 0) return raw[0];
  return undefined;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, {
      error: 'METHOD_NOT_ALLOWED',
      message: 'Use POST for /api/telegram/setup.',
    });
    return;
  }

  const result = await handleTelegramWebhookSetup({
    authHeader: getHeader(req, 'authorization'),
    hostHeader: getHeader(req, 'x-forwarded-host') || getHeader(req, 'host'),
  });
  sendJson(res, result.status, result.body);
}
