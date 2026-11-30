import type { IncomingMessage, ServerResponse } from 'node:http';
import { getVoiceAssistantStatus } from '../../server/voiceAssistantCore.ts';

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Use GET for status checks.' });
    return;
  }

  const result = getVoiceAssistantStatus();
  sendJson(res, result.status, result.body);
}
