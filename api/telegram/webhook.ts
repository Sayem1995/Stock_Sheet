import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleTelegramWebhook } from '../../server/telegramBotCore.ts';

const MAX_BODY_BYTES = 128 * 1024;

type VercelNodeRequest = IncomingMessage & {
  body?: unknown;
};

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function getClientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function getSecretHeader(req: IncomingMessage): string | undefined {
  const raw = req.headers['x-telegram-bot-api-secret-token'];
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && raw.length > 0) return raw[0];
  return undefined;
}

async function readJsonBody(
  req: VercelNodeRequest
): Promise<{ ok: true; value: unknown } | { ok: false; status: number; message: string }> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        return { ok: false, status: 413, message: 'Request payload is too large.' };
      }
      try {
        return { ok: true, value: JSON.parse(req.body) };
      } catch {
        return { ok: false, status: 400, message: 'Invalid JSON request payload.' };
      }
    }
    return { ok: true, value: req.body };
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        resolve({ ok: false, status: 413, message: 'Request payload is too large.' });
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({ ok: true, value: {} });
        return;
      }
      try {
        resolve({ ok: true, value: JSON.parse(raw) });
      } catch {
        resolve({ ok: false, status: 400, message: 'Invalid JSON request payload.' });
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, status: 400, message: 'Could not read request payload.' });
    });
  });
}

export default async function handler(req: VercelNodeRequest, res: ServerResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, {
      error: 'METHOD_NOT_ALLOWED',
      message: 'Use POST for /api/telegram/webhook.',
    });
    return;
  }

  const parsedBody = await readJsonBody(req);
  if (!parsedBody.ok) {
    sendJson(res, parsedBody.status, {
      error: 'INVALID_REQUEST_BODY',
      message: parsedBody.message,
    });
    return;
  }

  const result = await handleTelegramWebhook({
    secretHeader: getSecretHeader(req),
    body: parsedBody.value,
    clientIp: getClientIp(req),
  });
  sendJson(res, result.status, result.body);
}
