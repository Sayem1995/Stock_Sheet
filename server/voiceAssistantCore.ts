const DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';
const DEEPSEEK_MODEL = 'deepseek-chat';
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const MAX_CATALOG_ITEMS = 2500;
const MAX_CANDIDATES_FOR_AI = 95;
const MAX_SUGGESTIONS_RETURNED = 24;

export interface CatalogEntry {
  id: string;
  fullName: string;
  flavor: string;
  department: string;
  brand: string;
}

export interface VoiceMatchedOrderItem {
  itemId: string;
  fullName: string;
  flavor: string;
  department: string;
  subcategory: string;
  quantity: number;
}

export interface VoiceAssistantHttpResult {
  status: number;
  body: Record<string, unknown>;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'add',
  'box',
  'boxes',
  'can',
  'cart',
  'case',
  'cases',
  'find',
  'for',
  'from',
  'get',
  'i',
  'in',
  'into',
  'item',
  'items',
  'list',
  'look',
  'me',
  'more',
  'my',
  'need',
  'of',
  'on',
  'order',
  'pack',
  'packs',
  'piece',
  'pieces',
  'please',
  'product',
  'products',
  'put',
  'qty',
  'quantity',
  'search',
  'show',
  'some',
  'the',
  'to',
  'unit',
  'units',
  'want',
  'with',
]);

const NUMBER_WORDS: Record<string, number> = {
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
};

const TOKEN_SYNONYMS: Record<string, string[]> = {
  razz: ['raspberry'],
  raspberry: ['razz'],
  straw: ['strawberry'],
  water: ['watermelon'],
  melon: ['watermelon'],
  coke: ['coca', 'cola'],
  backwood: ['backwoods'],
  swisher: ['swishers'],
  geekbar: ['geek', 'bar'],
  vape: ['vapes'],
  blunt: ['blunts'],
  wrap: ['wraps'],
  ice: ['frozen', 'menthol'],
  frozen: ['ice'],
  lemon: ['lemonade'],
  berry: ['blueberry', 'strawberry', 'blackberry', 'raspberry'],
};

const rateBucket = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  if (rateBucket.size > 1000) {
    for (const [key, value] of rateBucket) {
      if (now >= value.resetAt) {
        rateBucket.delete(key);
      }
    }
  }
  const entry = rateBucket.get(ip);
  if (!entry || now >= entry.resetAt) {
    rateBucket.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT_MAX_REQUESTS;
}

function canonicalKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function getConfiguredDeepSeekKey(): string | null {
  const key = (process.env.DEEPSEEK_API_KEY ?? '').trim();
  if (!key || key === 'MY_DEEPSEEK_API_KEY') {
    return null;
  }
  return key;
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

function sanitizePositiveQty(value: unknown, fallback = 1): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(9999, Math.floor(parsed));
}

function extractFallbackQuantity(transcript: string): number {
  const cleaned = canonicalKey(transcript).replace(/\b(\d+)\s+k\b/g, '$1k');
  const words = cleaned.split(' ').filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^\d{1,3}$/.test(w)) {
      const next = words[i + 1] ?? '';
      if (next !== 'oz' && next !== 'ml' && next !== 'ct' && next !== 'k' && next !== 'piece') {
        const n = Number.parseInt(w, 10);
        if (n >= 1 && n <= 999) return n;
      }
    }
    if (NUMBER_WORDS[w]) {
      return NUMBER_WORDS[w];
    }
  }
  return 1;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  if (Math.abs(a.length - b.length) > 2) return 3;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function tokenizeQuery(transcript: string): { coreTokens: string[]; expandedTokens: string[] } {
  const normalized = canonicalKey(transcript).replace(/\b(\d+)\s+k\b/g, '$1k');
  const rawTokens = normalized.split(' ').filter(Boolean);
  const core = new Set<string>();
  const expanded = new Set<string>();

  for (const tok of rawTokens) {
    if (STOP_WORDS.has(tok)) continue;
    if (/^\d+$/.test(tok)) continue;
    if (NUMBER_WORDS[tok]) continue;
    if (tok.length < 2) continue;

    core.add(tok);
    expanded.add(tok);
    if (tok.length > 3 && tok.endsWith('s')) {
      expanded.add(tok.slice(0, -1));
    }
    const synonyms = TOKEN_SYNONYMS[tok];
    if (synonyms) {
      for (const syn of synonyms) expanded.add(syn);
    }
  }

  return { coreTokens: [...core], expandedTokens: [...expanded] };
}

interface ScoredCandidate {
  item: CatalogEntry;
  score: number;
  matchedCoreTokens: number;
}

function scoreCatalogAgainstTranscript(
  transcript: string,
  catalog: CatalogEntry[]
): ScoredCandidate[] {
  const normalizedTranscript = canonicalKey(transcript).replace(/\b(\d+)\s+k\b/g, '$1k');
  const { coreTokens, expandedTokens } = tokenizeQuery(transcript);

  if (coreTokens.length === 0) {
    return [];
  }

  const scored: ScoredCandidate[] = [];

  for (const item of catalog) {
    const fullKey = canonicalKey(item.fullName).replace(/\b(\d+)\s+k\b/g, '$1k');
    const flavorKey = canonicalKey(item.flavor).replace(/\b(\d+)\s+k\b/g, '$1k');
    const brandKey = canonicalKey(item.brand).replace(/\b(\d+)\s+k\b/g, '$1k');
    const deptKey = canonicalKey(item.department);
    const haystack = `${fullKey} ${flavorKey} ${brandKey} ${deptKey}`;
    const hayWords = [...new Set(haystack.split(' ').filter(Boolean))];

    let score = 0;
    let matchedCoreTokens = 0;

    if (fullKey.length >= 4 && normalizedTranscript.includes(fullKey)) {
      score += 60;
    }
    if (flavorKey.length >= 4 && normalizedTranscript.includes(flavorKey)) {
      score += 32;
    }
    if (brandKey.length >= 3 && normalizedTranscript.includes(brandKey)) {
      score += 14;
    }

    for (const token of coreTokens) {
      let bestTokenScore = 0;
      const singular = token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token;

      for (const word of hayWords) {
        if (word === token || word === singular) {
          bestTokenScore = Math.max(bestTokenScore, token.length >= 4 ? 14 : 9);
        } else if (
          token.length >= 3 &&
          (word.startsWith(token) || word.startsWith(singular) || (word.length >= 3 && token.startsWith(word)))
        ) {
          bestTokenScore = Math.max(bestTokenScore, 10);
        } else if (token.length >= 3 && word.includes(token)) {
          bestTokenScore = Math.max(bestTokenScore, 7);
        } else if (token.length >= 4 && word.length >= 4) {
          const dist = levenshtein(token, word);
          if (dist === 1) {
            bestTokenScore = Math.max(bestTokenScore, 8);
          } else if (dist === 2 && token.length >= 6 && word.length >= 6) {
            bestTokenScore = Math.max(bestTokenScore, 5);
          }
        }
      }

      if (bestTokenScore > 0) {
        score += bestTokenScore;
        matchedCoreTokens += 1;
      }
    }

    for (const token of expandedTokens) {
      if (coreTokens.includes(token)) continue;
      if (hayWords.includes(token) || (token.length >= 4 && haystack.includes(token))) {
        score += 4;
      }
    }

    if (score > 0) {
      scored.push({ item, score, matchedCoreTokens });
    }
  }

  scored.sort(
    (a, b) =>
      b.matchedCoreTokens - a.matchedCoreTokens ||
      b.score - a.score ||
      a.item.fullName.localeCompare(b.item.fullName)
  );
  return scored;
}

function buildSystemPrompt(candidates: CatalogEntry[]): string {
  const catalogLines = candidates
    .map(
      (item) =>
        `ID="${item.id}" | Product="${item.fullName}" | Flavor="${item.flavor}" | Subcategory="${item.brand}" | Category="${item.department}"`
    )
    .join('\n');

  return [
    'You are a voice order-list search assistant for a smoke shop and convenience store.',
    'Your ONLY job is to search the EXISTING Store Product List below and help the user add existing products to their Order List.',
    'CRITICAL RULE: You CANNOT create, invent, or generate any new product, flavor, brand, or category.',
    '',
    'Existing Store Product List:',
    catalogLines,
    '',
    'Rules:',
    '1. Every "itemId" you return MUST be an EXACT ID from the Existing Store Product List above.',
    '2. Extract "defaultQuantity" as the integer quantity spoken by the user (default 1 if not spoken).',
    '3. Put an item in "exactMatches" ONLY when the user clearly and unambiguously identified that specific product (e.g., "Add 3 Cali 20K Baja Blast", or explicitly listing two specific items like "2 Cali 20K Baja Blast and 3 Backwoods Russian Cream").',
    '4. If the spoken word/phrase matches MULTIPLE possible products (e.g., "Frozen", "Backwoods", "Mango", "Mint", "Blue", "Fanta", "Cali 20K") OR only partially / slightly matches one or more products in the list, DO NOT auto-pick just one in "exactMatches" — instead put ALL matching products (up to 24, best matches first) into "suggestions" so the user can select from them!',
    '5. Be generous with partial and fuzzy matches in "suggestions": if a spoken word even slightly matches a product name, flavor, or brand (prefix, substring, minor speech-to-text slip), STILL include it in "suggestions"!',
    '6. Only put a phrase in "unmatched" if it does NOT match any product in the list even slightly.',
    '7. Return ONLY valid JSON matching this exact schema:',
    '{"exactMatches":[{"itemId":"exact-id","quantity":1}],"suggestions":[{"itemId":"exact-id","quantity":1}],"unmatched":["string"],"defaultQuantity":1,"assistantMessage":"short friendly summary"}',
  ].join('\n');
}

export function getVoiceAssistantStatus(): VoiceAssistantHttpResult {
  return {
    status: 200,
    body: {
      configured: Boolean(getConfiguredDeepSeekKey()),
      provider: 'DeepSeek',
    },
  };
}

export async function parseVoiceAssistantRequest(
  rawBody: unknown,
  clientIp: string
): Promise<VoiceAssistantHttpResult> {
  if (isRateLimited(clientIp)) {
    return {
      status: 429,
      body: {
        error: 'RATE_LIMITED',
        message: 'Too many voice requests right now. Please wait a moment and try again.',
      },
    };
  }

  const apiKey = getConfiguredDeepSeekKey();
  if (!apiKey) {
    return {
      status: 503,
      body: {
        error: 'DEEPSEEK_NOT_CONFIGURED',
        message:
          'DeepSeek API key is not configured yet. Add DEEPSEEK_API_KEY in your environment variables or Secrets, then try again.',
      },
    };
  }

  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : undefined;
  const transcript = sanitizeString(body?.transcript, 800);
  if (!transcript) {
    return {
      status: 400,
      body: {
        error: 'EMPTY_TRANSCRIPT',
        message: 'Please speak or enter a product name to search and add to your Order List.',
      },
    };
  }

  const rawCatalog = Array.isArray(body?.catalog) ? body.catalog : [];
  const catalog: CatalogEntry[] = [];
  const catalogById = new Map<string, CatalogEntry>();

  for (const raw of rawCatalog.slice(0, MAX_CATALOG_ITEMS)) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const id = sanitizeString(obj.id, 120);
    const fullName = sanitizeString(obj.fullName, 160);
    if (!id || !fullName || catalogById.has(id)) continue;

    const entry: CatalogEntry = {
      id,
      fullName,
      flavor: sanitizeString(obj.flavor, 140) || fullName,
      department: sanitizeString(obj.department, 80) || 'OTHER / GENERAL',
      brand: sanitizeString(obj.brand, 80) || 'General',
    };
    catalogById.set(id, entry);
    catalog.push(entry);
  }

  if (catalog.length === 0) {
    return {
      status: 400,
      body: {
        error: 'EMPTY_CATALOG',
        message: 'Your product catalog is currently empty. Add or import products first.',
      },
    };
  }

  const fallbackQty = extractFallbackQuantity(transcript);
  const fuzzyScored = scoreCatalogAgainstTranscript(transcript, catalog);
  const candidates =
    catalog.length <= MAX_CANDIDATES_FOR_AI
      ? catalog
      : fuzzyScored.length > 0
        ? fuzzyScored.slice(0, MAX_CANDIDATES_FOR_AI).map((s) => s.item)
        : catalog.slice(0, 40);

  const systemPrompt = buildSystemPrompt(candidates);

  try {
    const upstream = await fetch(DEEPSEEK_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        temperature: 0.1,
        max_tokens: 900,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Voice search / order request: "${transcript}"` },
        ],
      }),
      signal: AbortSignal.timeout(18_000),
    });

    if (!upstream.ok) {
      const status = upstream.status;
      if (status === 401 || status === 403) {
        return {
          status: 502,
          body: {
            error: 'DEEPSEEK_AUTH_ERROR',
            message: 'DeepSeek rejected the API key. Double-check DEEPSEEK_API_KEY in your environment settings.',
          },
        };
      }
      if (status === 402) {
        return {
          status: 502,
          body: {
            error: 'DEEPSEEK_BALANCE_ERROR',
            message: 'Your DeepSeek account needs credit before processing voice requests.',
          },
        };
      }
      return {
        status: 502,
        body: {
          error: 'DEEPSEEK_UPSTREAM_ERROR',
          message: 'DeepSeek could not process that request right now. Please try again.',
        },
      };
    }

    const data = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = data.choices?.[0]?.message?.content;
    if (!rawContent || typeof rawContent !== 'string') {
      return {
        status: 502,
        body: {
          error: 'INVALID_AI_RESPONSE',
          message: 'DeepSeek returned an empty response. Please try speaking again.',
        },
      };
    }

    let parsedJson: {
      exactMatches?: unknown[];
      matches?: unknown[];
      suggestions?: unknown[];
      unmatched?: unknown[];
      defaultQuantity?: unknown;
      assistantMessage?: unknown;
    };
    try {
      parsedJson = JSON.parse(rawContent) as typeof parsedJson;
    } catch {
      return {
        status: 502,
        body: {
          error: 'INVALID_AI_JSON',
          message: 'Could not read the structured response from DeepSeek. Please try again.',
        },
      };
    }

    const defaultQty = sanitizePositiveQty(parsedJson.defaultQuantity, fallbackQty);

    // Strictly verify every ID against existing catalogById (NEVER fabricate new products)
    const exactById = new Map<string, VoiceMatchedOrderItem>();
    const rawExact = Array.isArray(parsedJson.exactMatches)
      ? parsedJson.exactMatches
      : Array.isArray(parsedJson.matches)
        ? parsedJson.matches
        : [];

    for (const entry of rawExact.slice(0, 20)) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const itemId = sanitizeString(obj.itemId ?? obj.id, 120);
      const catalogItem = catalogById.get(itemId);
      if (!catalogItem) continue;

      const qty = sanitizePositiveQty(obj.quantity ?? obj.orderQty, defaultQty);
      const existing = exactById.get(catalogItem.id);
      if (existing) {
        existing.quantity = Math.min(9999, existing.quantity + qty);
      } else {
        exactById.set(catalogItem.id, {
          itemId: catalogItem.id,
          fullName: catalogItem.fullName,
          flavor: catalogItem.flavor,
          department: catalogItem.department,
          subcategory: catalogItem.brand,
          quantity: qty,
        });
      }
    }

    const suggestionsById = new Map<string, VoiceMatchedOrderItem>();
    const rawSuggestions = Array.isArray(parsedJson.suggestions) ? parsedJson.suggestions : [];

    for (const entry of rawSuggestions.slice(0, MAX_SUGGESTIONS_RETURNED)) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const itemId = sanitizeString(obj.itemId ?? obj.id, 120);
      const catalogItem = catalogById.get(itemId);
      if (!catalogItem || exactById.has(catalogItem.id) || suggestionsById.has(catalogItem.id)) {
        continue;
      }
      suggestionsById.set(catalogItem.id, {
        itemId: catalogItem.id,
        fullName: catalogItem.fullName,
        flavor: catalogItem.flavor,
        department: catalogItem.department,
        subcategory: catalogItem.brand,
        quantity: sanitizePositiveQty(obj.quantity ?? obj.orderQty, defaultQty),
      });
    }

    // Partial-match guarantee: always include deterministic partial/fuzzy catalog matches
    for (const candidate of fuzzyScored) {
      if (suggestionsById.size >= MAX_SUGGESTIONS_RETURNED) break;
      if (exactById.has(candidate.item.id) || suggestionsById.has(candidate.item.id)) continue;
      suggestionsById.set(candidate.item.id, {
        itemId: candidate.item.id,
        fullName: candidate.item.fullName,
        flavor: candidate.item.flavor,
        department: candidate.item.department,
        subcategory: candidate.item.brand,
        quantity: defaultQty,
      });
    }

    let exactMatches = [...exactById.values()];
    let suggestions = [...suggestionsById.values()];

    const looksLikeMultiItemOrder = /\band\b|,|\+/i.test(transcript);
    if (exactMatches.length > 1 && !looksLikeMultiItemOrder) {
      const mergedSuggestions = new Map<string, VoiceMatchedOrderItem>();
      for (const item of exactMatches) mergedSuggestions.set(item.itemId, item);
      for (const item of suggestions) {
        if (!mergedSuggestions.has(item.itemId) && mergedSuggestions.size < MAX_SUGGESTIONS_RETURNED) {
          mergedSuggestions.set(item.itemId, item);
        }
      }
      exactMatches = [];
      suggestions = [...mergedSuggestions.values()];
    }

    const rawUnmatched = Array.isArray(parsedJson.unmatched)
      ? parsedJson.unmatched
          .map((u) => sanitizeString(u, 120))
          .filter(Boolean)
          .slice(0, 15)
      : [];
    const unmatched = exactMatches.length === 0 && suggestions.length === 0 ? rawUnmatched : [];

    if (exactMatches.length === 0 && suggestions.length === 0 && unmatched.length === 0) {
      return {
        status: 422,
        body: {
          error: 'NO_PRODUCTS_FOUND',
          message:
            'No matching product was found in your list. Voice AI only searches and adds existing products to your Order List.',
        },
      };
    }

    const assistantMessage =
      sanitizeString(parsedJson.assistantMessage, 240) ||
      (exactMatches.length > 0
        ? `Found ${exactMatches.length} exact ${exactMatches.length === 1 ? 'match' : 'matches'} for your Order List.`
        : suggestions.length > 0
          ? `Found ${suggestions.length} matching ${suggestions.length === 1 ? 'product' : 'products'} in your list — select below to add to Order List.`
          : 'No matching product was found in your catalog.');

    return {
      status: 200,
      body: {
        exactMatches,
        suggestions,
        unmatched,
        defaultQuantity: defaultQty,
        assistantMessage,
      },
    };
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      status: isTimeout ? 504 : 502,
      body: {
        error: isTimeout ? 'DEEPSEEK_TIMEOUT' : 'DEEPSEEK_NETWORK_ERROR',
        message: isTimeout
          ? 'DeepSeek took too long to respond. Please try again.'
          : 'Could not reach DeepSeek API right now. Please try again.',
      },
    };
  }
}
