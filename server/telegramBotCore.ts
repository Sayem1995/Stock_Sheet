import {
  applyOrderItemUpdate,
  constantTimeStringEquals,
  DOC_ID_REGEX,
  getAdminFirestore,
  isPermissionDeniedError,
  isPlainObject,
  loadStoreCatalog,
  matchCatalogByQuery,
  MAX_QUANTITY,
  normalizeText,
  verifyBearerToken,
  type AgentApiResult,
  type CatalogDocItem,
  type OrderUpdateMode,
} from './agentOrderCore.ts';

interface PendingDisambiguation {
  expiresAt: number;
  quantity: number;
  mode: OrderUpdateMode;
  candidates: CatalogDocItem[];
}

interface ParsedTelegramClause {
  query: string;
  quantity: number;
  mode: OrderUpdateMode;
}

const MAX_TEXT_LENGTH = 500;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_MSGS = 30;
const DISAMBIGUATION_TTL_MS = 5 * 60_000;

const chatRateLimits = new Map<string, { count: number; resetAt: number }>();
const pendingChoicesByChat = new Map<string, PendingDisambiguation>();

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  dozen: 12,
};

function checkChatRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = chatRateLimits.get(key);
  if (!bucket || now >= bucket.resetAt) {
    if (chatRateLimits.size > 500) {
      for (const [k, v] of chatRateLimits.entries()) {
        if (now >= v.resetAt) chatRateLimits.delete(k);
      }
    }
    chatRateLimits.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX_MSGS) return false;
  bucket.count += 1;
  return true;
}

function getAllowedTelegramUserIds(): Set<string> {
  const raw = (process.env.TELEGRAM_ALLOWED_USER_IDS || '').trim();
  const out = new Set<string>();
  if (!raw) return out;
  for (const part of raw.split(',')) {
    const clean = part.trim();
    if (/^\d{3,20}$/.test(clean)) {
      out.add(clean);
    }
  }
  return out;
}

async function sendTelegramMessage(botToken: string, chatId: number, text: string): Promise<void> {
  if (!Number.isSafeInteger(chatId)) return;
  const safeText = text.length > 3800 ? `${text.slice(0, 3780)}\n...` : text;
  const url = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: safeText,
        disable_web_page_preview: true,
      }),
    });
  } catch (err) {
    console.error('Failed to send Telegram reply:', err);
  }
}

function formatHelpMessage(): string {
  return [
    'StockSheet Order Bot Commands:',
    '',
    '• Add items:',
    '  add 3 Backwoods Chocolate',
    '  add 2 Cali 8K Mint and 4 Calypso Strawberry Lemonade',
    '  Backwoods Honey x5',
    '',
    '• Set exact quantity:',
    '  set Backwoods Chocolate to 5',
    '',
    '• Remove from order:',
    '  remove Backwoods Chocolate',
    '',
    '• View current order list:',
    '  /order',
    '',
    '• Search catalog:',
    '  /search backwoods',
  ].join('\n');
}

function parseSingleClause(rawClause: string, catalogItems: CatalogDocItem[]): ParsedTelegramClause | null {
  let text = rawClause.trim();
  if (!text) return null;

  // Remove command
  const removeMatch = text.match(/^(?:remove|delete|clear|drop|zero)\s+(.+)$/i);
  if (removeMatch) {
    const target = removeMatch[1].replace(/\bfrom\s+(?:my\s+)?(?:the\s+)?order(?:\s+list)?\b/gi, '').trim();
    if (!target) return null;
    return { query: target, quantity: 0, mode: 'set' };
  }

  // Set exact quantity: "set Backwoods Chocolate to 5" or "set 5 Backwoods Chocolate"
  const setToMatch = text.match(/^set\s+(.+?)\s+(?:to|=)\s+(\d{1,5})(?:\s*(?:units?|boxes?|packs?|cases?|pcs?))?$/i);
  if (setToMatch) {
    const qty = Number.parseInt(setToMatch[2], 10);
    if (Number.isFinite(qty) && qty >= 0 && qty <= MAX_QUANTITY) {
      return { query: setToMatch[1].trim(), quantity: qty, mode: 'set' };
    }
  }
  const setTrailingMatch = text.match(/^set\s+(.+?)\s+(\d{1,5})$/i);
  if (setTrailingMatch) {
    const qty = Number.parseInt(setTrailingMatch[2], 10);
    if (Number.isFinite(qty) && qty >= 0 && qty <= MAX_QUANTITY) {
      return { query: setTrailingMatch[1].trim(), quantity: qty, mode: 'set' };
    }
  }

  // Strip common ordering verbs
  const hadOrderVerb = /^(?:please\s+)?(?:add|order|put|need|get|give\s+me|want|buy)\b/i.test(text);
  text = text
    .replace(/^(?:please\s+)?(?:add|order|put|need|get|give\s+me|want|buy)\b\s*/i, '')
    .replace(/\bto\s+(?:my\s+)?(?:the\s+)?order(?:\s+list)?\b/gi, '')
    .trim();

  if (!text) return null;

  let quantity = 1;
  let foundQty = false;

  // Leading numeric qty: "3 Backwoods Chocolate", "3x Backwoods", "x3 Gatorade"
  const leadingNum = text.match(
    /^(?:x\s*)?(\d{1,5})\s*(?:x\b|units?\b|boxes?\b|packs?\b|cases?\b|pcs?\b|of\b)?\s+(.+)$/i
  );
  if (leadingNum) {
    const parsed = Number.parseInt(leadingNum[1], 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= MAX_QUANTITY) {
      quantity = parsed;
      foundQty = true;
      text = leadingNum[2].trim();
    }
  } else {
    // Leading number word: "two boxes of Backwoods", "three Gatorade"
    const leadingWordWithUnit = text.match(/^([a-z]+)\s+(?:units?\b|boxes?\b|packs?\b|cases?\b|of\b)\s*(.+)$/i);
    const leadingWordPlain = text.match(/^([a-z]+)\s+(.+)$/i);
    if (leadingWordWithUnit) {
      const val = NUMBER_WORDS[leadingWordWithUnit[1].toLowerCase()];
      if (val && leadingWordWithUnit[2].trim()) {
        quantity = val;
        foundQty = true;
        text = leadingWordWithUnit[2].trim();
      }
    } else if (leadingWordPlain) {
      const val = NUMBER_WORDS[leadingWordPlain[1].toLowerCase()];
      if (val && leadingWordPlain[2].trim()) {
        // Avoid stripping "Two Apples" if it's a direct product name
        const directNorm = normalizeText(text);
        const directProductExists =
          !hadOrderVerb &&
          catalogItems.some((item) => {
            const full = normalizeText(item.fullName);
            const flav = normalizeText(item.flavor);
            return full.includes(directNorm) || flav.includes(directNorm);
          });
        if (!directProductExists) {
          quantity = val;
          foundQty = true;
          text = leadingWordPlain[2].trim();
        }
      }
    }
  }

  // Trailing qty: "Backwoods Chocolate x3" or "Backwoods Chocolate 3 boxes"
  if (!foundQty) {
    const trailingNum = text.match(
      /^(.+?)\s+(?:x\s*(\d{1,5})|(\d{1,5})\s*(?:units?|boxes?|packs?|cases?|pcs?))$/i
    );
    if (trailingNum) {
      const parsed = Number.parseInt(trailingNum[2] || trailingNum[3], 10);
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= MAX_QUANTITY) {
        quantity = parsed;
        foundQty = true;
        text = trailingNum[1].trim();
      }
    }
  }

  if (!text) return null;
  return { query: text, quantity, mode: 'increment' };
}

function formatCandidateList(candidates: CatalogDocItem[], query: string): string {
  const lines = candidates.map(
    (c, idx) => `${idx + 1}. ${c.fullName} (${c.brand} · ${c.department})${c.orderQty > 0 ? ` [on order: ${c.orderQty}]` : ''}`
  );
  return `Multiple products matched "${query}". Reply with the number (1-${candidates.length}) to pick one:\n\n${lines.join('\n')}`;
}

async function processTelegramUpdate(params: {
  botToken: string;
  storeId: string;
  liveOrderDocId: string;
  body: unknown;
  clientIp: string;
}): Promise<AgentApiResult> {
  const { botToken, storeId, liveOrderDocId, body, clientIp } = params;

  if (!isPlainObject(body)) {
    return { status: 200, body: { ok: true, ignored: true } };
  }

  const rawMessage = body.message;
  if (!isPlainObject(rawMessage)) {
    return { status: 200, body: { ok: true, ignored: true } };
  }

  const chatObj = rawMessage.chat;
  const fromObj = rawMessage.from;
  const rawText = rawMessage.text;

  if (!isPlainObject(chatObj) || typeof chatObj.id !== 'number' || !Number.isSafeInteger(chatObj.id)) {
    return { status: 200, body: { ok: true, ignored: true } };
  }
  const chatId = chatObj.id;
  const fromUserId =
    isPlainObject(fromObj) && typeof fromObj.id === 'number' && Number.isSafeInteger(fromObj.id)
      ? String(fromObj.id)
      : '';

  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { status: 200, body: { ok: true, ignored: true } };
  }

  if (!checkChatRateLimit(`${clientIp}:${chatId}`)) {
    await sendTelegramMessage(botToken, chatId, 'Too many messages right now. Please wait a few seconds.');
    return { status: 200, body: { ok: true, rateLimited: true } };
  }

  const text = rawText.trim().slice(0, MAX_TEXT_LENGTH);
  const lower = text.toLowerCase();

  // Always allow /id so the store owner can find their numeric Telegram User ID
  if (lower === '/id' || lower === 'my id') {
    await sendTelegramMessage(
      botToken,
      chatId,
      `Your Telegram User ID is: ${fromUserId || 'unknown'}\n\nAdd this ID to TELEGRAM_ALLOWED_USER_IDS in your StockSheet server secrets to authorize this chat.`
    );
    return { status: 200, body: { ok: true } };
  }

  // Enforce strict Telegram user allowlist before ANY store catalog read or order write
  const allowedIds = getAllowedTelegramUserIds();
  if (!fromUserId || allowedIds.size === 0 || !allowedIds.has(fromUserId)) {
    await sendTelegramMessage(
      botToken,
      chatId,
      `This bot is private.\n\nYour Telegram User ID is: ${fromUserId || 'unknown'}\nTo authorize yourself, add this ID to TELEGRAM_ALLOWED_USER_IDS in your StockSheet server secrets.`
    );
    return { status: 200, body: { ok: true, unauthorizedUser: true } };
  }

  if (lower === '/start' || lower === '/help' || lower === 'help') {
    await sendTelegramMessage(botToken, chatId, formatHelpMessage());
    return { status: 200, body: { ok: true } };
  }

  let db;
  try {
    db = getAdminFirestore();
  } catch (err) {
    console.error('Telegram handler failed to init Firebase Admin:', err);
    await sendTelegramMessage(botToken, chatId, 'Server Firestore connection is not configured yet.');
    return { status: 200, body: { ok: false } };
  }

  const chatKey = String(chatId);

  try {
    // Handle quick numbered reply to a recent ambiguous match
    const pending = pendingChoicesByChat.get(chatKey);
    if (pending && Date.now() < pending.expiresAt && /^\d{1,2}$/.test(text)) {
      const idx = Number.parseInt(text, 10) - 1;
      if (idx >= 0 && idx < pending.candidates.length) {
        const chosen = pending.candidates[idx];
        pendingChoicesByChat.delete(chatKey);
        const updated = await applyOrderItemUpdate({
          db,
          storeId,
          itemId: chosen.id,
          quantity: pending.quantity,
          mode: pending.mode,
          liveOrderDocId,
        });
        if (!updated) {
          await sendTelegramMessage(botToken, chatId, `Could not find "${chosen.fullName}" anymore.`);
        } else if (updated.newQuantity === 0) {
          await sendTelegramMessage(
            botToken,
            chatId,
            `Removed ${updated.fullName} (${updated.brand}) from your Order List.`
          );
        } else {
          const action = updated.mode === 'set' ? `Set to ${updated.newQuantity}` : `Added ${pending.quantity}`;
          await sendTelegramMessage(
            botToken,
            chatId,
            `✅ ${action}: ${updated.fullName} (${updated.brand})\nCurrent Order Qty: ${updated.newQuantity}`
          );
        }
        return { status: 200, body: { ok: true } };
      }
    }

    const catalog = await loadStoreCatalog(db, storeId);
    if (!catalog.exists) {
      await sendTelegramMessage(botToken, chatId, 'Store workspace was not found in Firestore.');
      return { status: 200, body: { ok: false } };
    }

    // View live order list
    if (
      lower === '/order' ||
      lower === '/orders' ||
      lower === 'order' ||
      lower === 'orders' ||
      lower === 'order list' ||
      lower === 'show order' ||
      lower === 'my order'
    ) {
      const ordered = catalog.items
        .filter((i) => i.orderQty > 0)
        .sort((a, b) => a.department.localeCompare(b.department) || a.brand.localeCompare(b.brand) || a.fullName.localeCompare(b.fullName));

      if (ordered.length === 0) {
        await sendTelegramMessage(botToken, chatId, 'Your Order List is currently empty.');
        return { status: 200, body: { ok: true } };
      }

      const totalUnits = ordered.reduce((sum, i) => sum + i.orderQty, 0);
      const previewLines = ordered
        .slice(0, 40)
        .map((i) => `• ${i.orderQty} × ${i.fullName} (${i.brand})`);
      const moreNote = ordered.length > 40 ? `\n...and ${ordered.length - 40} more items in StockSheet.` : '';
      await sendTelegramMessage(
        botToken,
        chatId,
        `Active Order List (${ordered.length} items · ${totalUnits} units):\n\n${previewLines.join('\n')}${moreNote}`
      );
      return { status: 200, body: { ok: true } };
    }

    // Search catalog
    const searchMatch = text.match(/^(?:\/search|search|find|lookup|show)\s+(.+)$/i);
    if (searchMatch) {
      const searchQ = searchMatch[1].trim();
      const matched = matchCatalogByQuery(catalog.items, searchQ);
      if (matched.status === 'not_found') {
        await sendTelegramMessage(botToken, chatId, `No products found matching "${searchQ}".`);
      } else {
        const lines = matched.candidates.map(
          (c, i) => `${i + 1}. ${c.fullName} (${c.brand} · ${c.department})${c.orderQty > 0 ? ` — on order: ${c.orderQty}` : ''}`
        );
        await sendTelegramMessage(botToken, chatId, `Matches for "${searchQ}":\n\n${lines.join('\n')}`);
      }
      return { status: 200, body: { ok: true } };
    }

    // Split multi-item orders ("add 2 Backwoods Chocolate and 3 Calypso Strawberry Lemonade")
    const rawClauses = text
      .split(/\s*(?:\n|,|\band\b|\bplus\b)\s*/i)
      .map((c) => c.trim())
      .filter(Boolean);

    const parsedClauses: ParsedTelegramClause[] = [];
    for (const clause of rawClauses) {
      const parsed = parseSingleClause(clause, catalog.items);
      if (parsed) parsedClauses.push(parsed);
    }

    if (parsedClauses.length === 0) {
      await sendTelegramMessage(
        botToken,
        chatId,
        'I did not understand that command. Try:\nadd 3 Backwoods Chocolate\n\nSend /help for more examples.'
      );
      return { status: 200, body: { ok: true } };
    }

    const replyParts: string[] = [];
    pendingChoicesByChat.delete(chatKey);

    for (const clause of parsedClauses.slice(0, 10)) {
      const matched = matchCatalogByQuery(catalog.items, clause.query);

      if (matched.status === 'not_found') {
        replyParts.push(`❌ Not found: "${clause.query}"`);
        continue;
      }

      if (matched.status === 'ambiguous') {
        pendingChoicesByChat.set(chatKey, {
          expiresAt: Date.now() + DISAMBIGUATION_TTL_MS,
          quantity: clause.quantity,
          mode: clause.mode,
          candidates: matched.candidates,
        });
        replyParts.push(formatCandidateList(matched.candidates, clause.query));
        continue;
      }

      const target = matched.match!;
      const updated = await applyOrderItemUpdate({
        db,
        storeId,
        itemId: target.id,
        quantity: clause.quantity,
        mode: clause.mode,
        liveOrderDocId,
      });

      if (!updated) {
        replyParts.push(`❌ Could not update "${target.fullName}".`);
      } else if (updated.newQuantity === 0) {
        replyParts.push(`🗑️ Removed ${updated.fullName} (${updated.brand}) from Order List.`);
      } else if (updated.mode === 'set') {
        replyParts.push(`✅ Set ${updated.fullName} (${updated.brand}) → ${updated.newQuantity}`);
      } else {
        replyParts.push(
          `✅ Added ${clause.quantity} × ${updated.fullName} (${updated.brand}) → Total: ${updated.newQuantity}`
        );
      }
    }

    await sendTelegramMessage(botToken, chatId, replyParts.join('\n\n'));
    return { status: 200, body: { ok: true } };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      console.error('Firestore PERMISSION_DENIED in Telegram handler:', err);
      await sendTelegramMessage(
        botToken,
        chatId,
        'Firestore permission denied on server. Check that Cloud Datastore User is granted in Google Cloud IAM.'
      );
      return { status: 200, body: { ok: false } };
    }
    console.error('Unexpected error in Telegram handler:', err);
    await sendTelegramMessage(botToken, chatId, 'Something went wrong updating StockSheet. Please try again.');
    return { status: 200, body: { ok: false } };
  }
}

export async function handleTelegramWebhook(params: {
  secretHeader: string | undefined;
  body: unknown;
  clientIp: string;
}): Promise<AgentApiResult> {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const storeId = (process.env.STOCKSHEET_STORE_ID || '').trim();
  const liveOrderDocId = (process.env.STOCKSHEET_LIVE_ORDER_DOC_ID || 'current').trim() || 'current';

  if (!botToken || !webhookSecret || webhookSecret.length < 16 || !DOC_ID_REGEX.test(storeId)) {
    return {
      status: 503,
      body: {
        error: 'TELEGRAM_NOT_CONFIGURED',
        message:
          'TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET (min 16 chars), and STOCKSHEET_STORE_ID must be configured.',
      },
    };
  }

  // Always verify Telegram's secret token header in constant time
  if (!params.secretHeader || !constantTimeStringEquals(params.secretHeader.trim(), webhookSecret)) {
    return {
      status: 401,
      body: {
        error: 'UNAUTHORIZED',
        message: 'Invalid Telegram webhook secret token.',
      },
    };
  }

  return processTelegramUpdate({
    botToken,
    storeId,
    liveOrderDocId,
    body: params.body,
    clientIp: params.clientIp,
  });
}

let devPollerStarted = false;

/**
 * In local/preview dev (where inbound webhooks cannot reach behind Google auth),
 * automatically runs lightweight long-polling ONLY if no production webhook is set.
 */
export function startDevTelegramPoller(): void {
  if (devPollerStarted || process.env.NODE_ENV === 'production') return;

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const storeId = (process.env.STOCKSHEET_STORE_ID || '').trim();
  const liveOrderDocId = (process.env.STOCKSHEET_LIVE_ORDER_DOC_ID || 'current').trim() || 'current';

  if (!botToken || !DOC_ID_REGEX.test(storeId)) return;
  devPollerStarted = true;

  void (async () => {
    try {
      const infoRes = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getWebhookInfo`
      );
      if (infoRes.ok) {
        const infoJson = (await infoRes.json()) as { ok?: boolean; result?: { url?: string } };
        if (infoJson.ok && infoJson.result?.url) {
          console.log('Telegram webhook already configured — dev poller staying idle.');
          return;
        }
      }
    } catch {
      // Proceed to attempt polling with backoff
    }

    console.log('Telegram bot dev listener active (long-polling).');
    let offset = 0;

    while (devPollerStarted) {
      try {
        const pollUrl =
          `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getUpdates` +
          `?timeout=25&offset=${offset}&allowed_updates=${encodeURIComponent(JSON.stringify(['message']))}`;
        const res = await fetch(pollUrl);

        if (res.status === 409) {
          // Another instance/webhook is active — back off calmly
          await new Promise((r) => setTimeout(r, 30_000));
          continue;
        }

        if (!res.ok) {
          await new Promise((r) => setTimeout(r, 5_000));
          continue;
        }

        const data = (await res.json()) as {
          ok?: boolean;
          result?: Array<{ update_id?: number; message?: unknown }>;
        };

        if (data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            if (typeof update.update_id === 'number') {
              offset = Math.max(offset, update.update_id + 1);
            }
            await processTelegramUpdate({
              botToken,
              storeId,
              liveOrderDocId,
              body: update,
              clientIp: 'telegram-poll',
            });
          }
        }
      } catch {
        await new Promise((r) => setTimeout(r, 5_000));
      }
    }
  })();
}

/**
 * In production deployments (e.g. Cloud Run via AI Studio Deploy), automatically registers
 * the permanent HTTPS webhook with Telegram when a public non-preview APP_URL is present.
 */
export function autoRegisterTelegramWebhookInProduction(): void {
  if (process.env.NODE_ENV !== 'production') return;

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const appUrlRaw = (process.env.APP_URL || '').trim();

  if (!botToken || !webhookSecret || webhookSecret.length < 16 || !appUrlRaw) return;

  let baseOrigin = '';
  try {
    const parsed = new URL(appUrlRaw);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      host !== 'localhost' &&
      !host.startsWith('127.') &&
      !host.startsWith('ais-dev-') &&
      !host.startsWith('ais-pre-')
    ) {
      baseOrigin = parsed.origin;
    }
  } catch {
    return;
  }

  if (!baseOrigin) return;

  const webhookUrl = `${baseOrigin}/api/telegram/webhook`;
  void fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/setWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: webhookSecret,
      allowed_updates: ['message'],
    }),
  })
    .then(async (res) => {
      const data = (await res.json()) as { ok?: boolean };
      if (res.ok && data.ok) {
        console.log('Telegram production webhook registered.');
      }
    })
    .catch(() => {
      // Non-fatal on startup
    });
}

export async function handleTelegramWebhookSetup(params: {
  authHeader: string | undefined;
  hostHeader: string | undefined;
}): Promise<AgentApiResult> {
  const configuredApiKey = (process.env.STOCKSHEET_AGENT_API_KEY || '').trim();
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();

  if (!configuredApiKey || configuredApiKey.length < 16) {
    return {
      status: 503,
      body: { error: 'AGENT_NOT_CONFIGURED', message: 'STOCKSHEET_AGENT_API_KEY is not configured.' },
    };
  }

  if (!verifyBearerToken(params.authHeader, configuredApiKey)) {
    return {
      status: 401,
      body: { error: 'UNAUTHORIZED', message: 'Missing or invalid Bearer API key.' },
    };
  }

  if (!botToken || !webhookSecret || webhookSecret.length < 16) {
    return {
      status: 503,
      body: {
        error: 'TELEGRAM_NOT_CONFIGURED',
        message: 'Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET (min 16 chars) in server secrets first.',
      },
    };
  }

  // Derive webhook URL strictly from APP_URL or validated Host header (no arbitrary user-supplied URL)
  const appUrlRaw = (process.env.APP_URL || '').trim();
  let baseOrigin = '';
  if (appUrlRaw) {
    try {
      const parsed = new URL(appUrlRaw);
      if (parsed.protocol === 'https:') {
        baseOrigin = parsed.origin;
      }
    } catch {
      baseOrigin = '';
    }
  }
  if (!baseOrigin && params.hostHeader) {
    const cleanHost = params.hostHeader.trim();
    if (/^[a-zA-Z0-9.-]+(?::\d+)?$/.test(cleanHost) && !cleanHost.startsWith('localhost') && !cleanHost.startsWith('127.')) {
      baseOrigin = `https://${cleanHost}`;
    }
  }

  if (!baseOrigin) {
    return {
      status: 400,
      body: {
        error: 'PUBLIC_HTTPS_URL_REQUIRED',
        message: 'Telegram webhooks require a public HTTPS app URL (set APP_URL or call from your deployed HTTPS URL).',
      },
    };
  }

  const webhookUrl = `${baseOrigin}/api/telegram/webhook`;
  const telegramApiUrl = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/setWebhook`;

  try {
    const res = await fetch(telegramApiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: webhookSecret,
        allowed_updates: ['message'],
      }),
    });
    const data = (await res.json()) as { ok?: boolean; description?: string };
    if (!res.ok || !data.ok) {
      return {
        status: 502,
        body: {
          error: 'TELEGRAM_API_ERROR',
          message: data.description || 'Telegram rejected the webhook registration.',
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        webhookUrl,
        message: 'Telegram webhook connected successfully!',
      },
    };
  } catch (err) {
    console.error('Failed calling Telegram setWebhook:', err);
    return {
      status: 502,
      body: {
        error: 'TELEGRAM_NETWORK_ERROR',
        message: 'Could not reach Telegram Bot API.',
      },
    };
  }
}
