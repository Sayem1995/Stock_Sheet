import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';

export interface AgentApiResult {
  status: number;
  body: Record<string, unknown>;
}

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

export interface CatalogDocItem {
  id: string;
  department: string;
  brand: string;
  fullName: string;
  flavor: string;
  notes: string;
  orderQty: number;
}

export type OrderUpdateMode = 'increment' | 'set';

export interface OrderUpdateResult {
  itemId: string;
  department: string;
  brand: string;
  fullName: string;
  flavor: string;
  previousQuantity: number;
  newQuantity: number;
  mode: OrderUpdateMode;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
export const MAX_QUANTITY = 100_000;
const MAX_CATALOG_SCAN = 2500;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;

const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();
const CATALOG_CACHE_TTL_MS = 5 * 60_000;
const catalogCacheByStore = new Map<
  string,
  { fetchedAt: number; exists: boolean; items: CatalogDocItem[] }
>();

let cachedConfig: FirebaseAppletConfig | null = null;
let cachedDb: Firestore | null = null;

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const candidatePaths = [
    path.resolve(__dirname, '../firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const configPath of candidatePaths) {
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw) as FirebaseAppletConfig;
      cachedConfig = parsed;
      return parsed;
    }
  }
  cachedConfig = {};
  return cachedConfig;
}

export function getAdminFirestore(): Firestore {
  if (cachedDb) return cachedDb;

  const config = loadFirebaseAppletConfig();
  const projectId = (config.projectId || '').trim();
  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('FIREBASE_PROJECT_UNCONFIGURED');
  }

  const envDbId = (process.env.FIREBASE_DATABASE_ID || '').trim();
  const configDbId = (config.firestoreDatabaseId || '').trim();
  const databaseId = envDbId || configDbId;

  if (databaseId === 'remixed-firestore-database-id') {
    throw new Error('FIREBASE_DATABASE_UNCONFIGURED');
  }

  // Uses Application Default Credentials (no downloaded service account private key JSON)
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  cachedDb =
    databaseId && databaseId !== '(default)'
      ? getFirestore(app, databaseId)
      : getFirestore(app);

  return cachedDb;
}

function shortHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Matches sanitizeDocId in src/utils/firestoreSync.ts so document IDs and
 * liveOrder.quantities map keys stay 100% identical between browser & server.
 */
export function sanitizeDocId(raw: string, prefix = 'id'): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) {
    return `${prefix}-${shortHash(raw || Date.now().toString())}`;
  }
  if (cleaned.length <= 120) {
    return cleaned;
  }
  return `${cleaned.slice(0, 108)}-${shortHash(raw)}`;
}

export function clampInt(value: number, minVal: number, maxVal: number): number {
  if (!Number.isFinite(value)) return minVal;
  return Math.max(minVal, Math.min(maxVal, Math.floor(value)));
}

export function constantTimeStringEquals(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest();
  return timingSafeEqual(expectedDigest, providedDigest);
}

export function verifyBearerToken(authHeader: string | undefined, expectedSecret: string): boolean {
  if (!authHeader || typeof authHeader !== 'string') return false;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const provided = match[1].trim();
  if (!provided) return false;
  return constantTimeStringEquals(provided, expectedSecret);
}

function checkRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(clientKey);
  if (!bucket || now >= bucket.resetAt) {
    if (rateLimitBuckets.size > 1000) {
      for (const [k, v] of rateLimitBuckets.entries()) {
        if (now >= v.resetAt) rateLimitBuckets.delete(k);
      }
    }
    rateLimitBuckets.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  bucket.count += 1;
  return true;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function tokenize(raw: string): string[] {
  const norm = normalizeText(raw);
  return norm ? norm.split(/\s+/).filter(Boolean) : [];
}

function singularizeToken(token: string): string {
  if (token.length >= 5 && token.endsWith('ies')) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.length >= 4 && token.endsWith('es') && !token.endsWith('ees')) {
    return token.slice(0, -2);
  }
  if (token.length >= 4 && token.endsWith('s') && !token.endsWith('ss')) {
    return token.slice(0, -1);
  }
  return token;
}

function splitAlphaDigit(token: string): string[] {
  const parts = token.match(/[a-z]+|\d+/g);
  return parts && parts.length > 1 ? parts : [token];
}

function isWithinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

export function scoreCatalogItem(
  item: CatalogDocItem,
  normQuery: string,
  queryTokens: string[]
): number {
  if (!normQuery || queryTokens.length === 0) return 0;

  const normFull = normalizeText(item.fullName);
  const normFlavor = normalizeText(item.flavor);
  const normBrand = normalizeText(item.brand);
  const normDept = normalizeText(item.department);
  const normNotes = normalizeText(item.notes);
  const combined = `${normBrand} ${normFlavor} ${normFull} ${normDept} ${normNotes}`.trim();
  const compactCombined = combined.replace(/\s+/g, '');
  const compactQuery = normQuery.replace(/\s+/g, '');
  const combinedTokens = combined.split(/\s+/).filter(Boolean);

  if (normFull === normQuery) return 1000;
  if (`${normBrand} ${normFull}`.trim() === normQuery) return 970;
  if (`${normBrand} ${normFlavor}`.trim() === normQuery) return 960;
  if (normBrand === normQuery) return 900;
  if (normFlavor === normQuery) return 620;

  let score = 0;
  if (normFull.startsWith(normQuery)) score += 320;
  else if (normFlavor.startsWith(normQuery)) score += 280;
  else if (normBrand.startsWith(normQuery)) score += 250;
  else if (normFull.includes(normQuery)) score += 220;
  else if (normBrand.includes(normQuery) || normFlavor.includes(normQuery)) score += 190;
  else if (compactQuery.length >= 3 && compactCombined.includes(compactQuery)) score += 180;
  else if (normDept.includes(normQuery)) score += 120;

  const expandedTokens = queryTokens.flatMap((t) => splitAlphaDigit(t));
  const tokensToScore = expandedTokens.length > queryTokens.length ? expandedTokens : queryTokens;

  let matchedTokens = 0;
  let exactTokenHits = 0;

  for (const qt of tokensToScore) {
    const stem = singularizeToken(qt);
    if (combinedTokens.includes(qt)) {
      matchedTokens++;
      exactTokenHits++;
      score += 70;
    } else if (stem !== qt && combinedTokens.includes(stem)) {
      matchedTokens++;
      exactTokenHits++;
      score += 65;
    } else if (
      combinedTokens.some((ct) => ct.startsWith(qt) || (stem !== qt && ct.startsWith(stem)))
    ) {
      matchedTokens++;
      score += 55;
    } else if (
      combined.includes(qt) ||
      compactCombined.includes(qt) ||
      (stem !== qt && combined.includes(stem))
    ) {
      matchedTokens++;
      score += 42;
    } else if (
      qt.length >= 4 &&
      combinedTokens.some((ct) => ct.length >= 4 && isWithinOneEdit(qt, ct))
    ) {
      matchedTokens++;
      score += 30;
    }
  }

  if (matchedTokens === 0) return 0;

  if (matchedTokens === tokensToScore.length) {
    score += 240 + exactTokenHits * 15;
  } else if (tokensToScore.length >= 2) {
    const ratio = matchedTokens / tokensToScore.length;
    if (ratio < 0.5 && score < 120) return 0;
    score = Math.round(score * ratio);
  }

  return score;
}

export function isPermissionDeniedError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (code === 7 || code === 'permission-denied' || code === 'PERMISSION_DENIED') {
      return true;
    }
  }
  const message = err instanceof Error ? err.message : String(err ?? '');
  return message.includes('PERMISSION_DENIED') || message.includes('7 PERMISSION_DENIED');
}

export function isQuotaExceededError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (code === 8 || code === 'resource-exhausted' || code === 'RESOURCE_EXHAUSTED') {
      return true;
    }
  }
  const message = err instanceof Error ? err.message : String(err ?? '');
  return (
    message.includes('RESOURCE_EXHAUSTED') ||
    message.includes('Quota exceeded') ||
    message.includes('8 RESOURCE_EXHAUSTED')
  );
}

export async function loadStoreCatalog(
  db: Firestore,
  storeId: string,
  options?: { forceRefresh?: boolean }
): Promise<{ exists: boolean; items: CatalogDocItem[] }> {
  const storeRef = db.collection('stores').doc(storeId);
  const cached = catalogCacheByStore.get(storeId);
  const now = Date.now();

  // Reuse in-memory catalog metadata for 5 minutes and only fetch the 1-doc liveOrder mirror
  // (cuts Shortcut/Telegram Firestore reads from ~1,534 reads/call down to 1 read/call).
  if (!options?.forceRefresh && cached && cached.exists && now - cached.fetchedAt < CATALOG_CACHE_TTL_MS) {
    try {
      const liveOrderSnap = await storeRef.collection('liveOrder').doc('current').get();
      const liveMap =
        liveOrderSnap.exists &&
        typeof liveOrderSnap.data()?.quantities === 'object' &&
        liveOrderSnap.data()?.quantities !== null
          ? (liveOrderSnap.data()?.quantities as Record<string, unknown>)
          : null;

      if (liveMap) {
        const refreshedItems = cached.items.map((item) => {
          const safeKey = sanitizeDocId(item.id, 'sku');
          const rawLiveQty = liveMap[safeKey];
          const orderQty =
            typeof rawLiveQty === 'number' && Number.isFinite(rawLiveQty)
              ? clampInt(rawLiveQty, 0, MAX_QUANTITY)
              : 0;
          return { ...item, orderQty };
        });
        cached.items = refreshedItems;
        return { exists: true, items: refreshedItems };
      }
    } catch {
      // Fall through to cached quantities if liveOrder check fails transiently
    }
    return { exists: true, items: cached.items };
  }

  const storeSnap = await storeRef.get();
  if (!storeSnap.exists) {
    catalogCacheByStore.delete(storeId);
    return { exists: false, items: [] };
  }

  const [itemsSnap, liveOrderSnap] = await Promise.all([
    storeRef.collection('items').where('ownerId', '==', storeId).limit(MAX_CATALOG_SCAN).get(),
    storeRef.collection('liveOrder').doc('current').get(),
  ]);

  const liveMap =
    liveOrderSnap.exists &&
    typeof liveOrderSnap.data()?.quantities === 'object' &&
    liveOrderSnap.data()?.quantities !== null
      ? (liveOrderSnap.data()?.quantities as Record<string, unknown>)
      : null;

  const items: CatalogDocItem[] = itemsSnap.docs.map((d) => {
    const data = d.data();
    const safeKey = sanitizeDocId(d.id, 'sku');
    const rawLiveQty = liveMap ? liveMap[safeKey] : undefined;
    const orderQty =
      typeof rawLiveQty === 'number' && Number.isFinite(rawLiveQty)
        ? clampInt(rawLiveQty, 0, MAX_QUANTITY)
        : typeof data.orderQty === 'number' && Number.isFinite(data.orderQty)
          ? clampInt(data.orderQty, 0, MAX_QUANTITY)
          : 0;

    return {
      id: d.id,
      department: typeof data.department === 'string' ? data.department : 'VAPES',
      brand: typeof data.brand === 'string' ? data.brand : 'General',
      fullName: typeof data.fullName === 'string' ? data.fullName : d.id,
      flavor: typeof data.flavor === 'string' ? data.flavor : String(data.fullName ?? d.id),
      notes: typeof data.notes === 'string' ? data.notes : '',
      orderQty,
    };
  });

  catalogCacheByStore.set(storeId, { fetchedAt: now, exists: true, items });
  return { exists: true, items };
}

export function matchCatalogByQuery(
  items: CatalogDocItem[],
  queryText: string,
  options?: { departmentFilter?: string | null; brandFilter?: string | null }
): {
  status: 'matched' | 'ambiguous' | 'not_found';
  match?: CatalogDocItem;
  candidates: CatalogDocItem[];
} {
  let pool = items;
  if (options?.departmentFilter) {
    const normDept = normalizeText(options.departmentFilter);
    const filtered = pool.filter((c) => normalizeText(c.department).includes(normDept));
    if (filtered.length > 0) pool = filtered;
  }
  if (options?.brandFilter) {
    const normBrand = normalizeText(options.brandFilter);
    const filtered = pool.filter((c) => normalizeText(c.brand).includes(normBrand));
    if (filtered.length > 0) pool = filtered;
  }

  const normQuery = normalizeText(queryText);
  const queryTokens = tokenize(queryText);

  const scored = pool
    .map((item) => ({ item, score: scoreCatalogItem(item, normQuery, queryTokens) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.item.fullName.localeCompare(b.item.fullName);
    });

  if (scored.length === 0) {
    return { status: 'not_found', candidates: [] };
  }

  const top = scored[0];
  const second = scored[1];
  const isClearMatch =
    scored.length === 1 ||
    (top.score >= 900 && (!second || top.score > second.score)) ||
    (second !== undefined && top.score >= 300 && top.score - second.score >= 120);

  const minCandidateScore = top.score >= 180 ? Math.max(80, Math.round(top.score * 0.45)) : 1;
  const relevantCandidates = scored
    .filter((s) => s.score >= minCandidateScore)
    .slice(0, 12)
    .map((s) => s.item);

  if (isClearMatch) {
    return {
      status: 'matched',
      match: top.item,
      candidates: relevantCandidates,
    };
  }

  return {
    status: 'ambiguous',
    candidates: relevantCandidates,
  };
}

export async function applyOrderItemUpdate(params: {
  db: Firestore;
  storeId: string;
  itemId: string;
  quantity: number;
  mode: OrderUpdateMode;
  liveOrderDocId?: string;
}): Promise<OrderUpdateResult | null> {
  const liveOrderDocId = params.liveOrderDocId || 'current';
  const storeRef = params.db.collection('stores').doc(params.storeId);
  const itemRef = storeRef.collection('items').doc(params.itemId);
  const liveOrderRef = storeRef.collection('liveOrder').doc(liveOrderDocId);
  const safeMapKey = sanitizeDocId(params.itemId, 'sku');

  return params.db.runTransaction(async (tx) => {
    const [itemDoc, liveOrderDoc] = await Promise.all([tx.get(itemRef), tx.get(liveOrderRef)]);
    if (!itemDoc.exists) {
      return null;
    }

    const itemData = itemDoc.data() || {};
    const liveData = liveOrderDoc.exists ? liveOrderDoc.data() || {} : null;
    const liveQuantities =
      liveData && typeof liveData.quantities === 'object' && liveData.quantities !== null
        ? (liveData.quantities as Record<string, unknown>)
        : null;

    const rawLiveQty = liveQuantities ? liveQuantities[safeMapKey] : undefined;
    const currentQty =
      typeof rawLiveQty === 'number' && Number.isFinite(rawLiveQty)
        ? clampInt(rawLiveQty, 0, MAX_QUANTITY)
        : typeof itemData.orderQty === 'number' && Number.isFinite(itemData.orderQty)
          ? clampInt(itemData.orderQty, 0, MAX_QUANTITY)
          : 0;

    const nextQty =
      params.mode === 'set'
        ? clampInt(params.quantity, 0, MAX_QUANTITY)
        : clampInt(currentQty + params.quantity, 0, MAX_QUANTITY);

    // 1. Update catalog item orderQty (schema-matched with firestore.rules isValidItem)
    tx.update(itemRef, {
      orderQty: nextQty,
      updatedAt: FieldValue.serverTimestamp(),
    });

    // 2. Update single-doc liveOrder/current mirror (schema-matched with isValidLiveOrder)
    if (!liveOrderDoc.exists) {
      tx.set(liveOrderRef, {
        ownerId: params.storeId,
        quantities: nextQty > 0 ? { [safeMapKey]: nextQty } : {},
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      tx.update(liveOrderRef, {
        [`quantities.${safeMapKey}`]: nextQty > 0 ? nextQty : FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // Note: Do NOT touch parent storeRef.updatedAt on order-qty edits;
    // liveOrder/current already syncs order quantities to all clients in 1 read
    // without triggering a full catalog re-download.

    const cached = catalogCacheByStore.get(params.storeId);
    if (cached) {
      const idx = cached.items.findIndex((i) => i.id === params.itemId);
      if (idx >= 0) {
        cached.items[idx] = { ...cached.items[idx], orderQty: nextQty };
      }
    }

    return {
      itemId: params.itemId,
      department: typeof itemData.department === 'string' ? itemData.department : 'VAPES',
      brand: typeof itemData.brand === 'string' ? itemData.brand : 'General',
      fullName: typeof itemData.fullName === 'string' ? itemData.fullName : params.itemId,
      flavor:
        typeof itemData.flavor === 'string'
          ? itemData.flavor
          : String(itemData.fullName ?? params.itemId),
      previousQuantity: currentQty,
      newQuantity: nextQty,
      mode: params.mode,
    };
  });
}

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

export interface ParsedOrderClause {
  query: string;
  quantity: number;
  mode: OrderUpdateMode;
}

export function parseSingleNaturalOrderClause(
  rawClause: string,
  catalogItems: CatalogDocItem[]
): ParsedOrderClause | null {
  let text = rawClause.trim();
  if (!text) return null;

  const removeMatch = text.match(/^(?:remove|delete|clear|drop|zero)\s+(.+)$/i);
  if (removeMatch) {
    const target = removeMatch[1]
      .replace(/\bfrom\s+(?:my\s+)?(?:the\s+)?order(?:\s+list)?\b/gi, '')
      .trim();
    if (!target) return null;
    return { query: target, quantity: 0, mode: 'set' };
  }

  const setToMatch = text.match(
    /^set\s+(.+?)\s+(?:to|=)\s+(\d{1,5})(?:\s*(?:units?|boxes?|packs?|cases?|pcs?))?$/i
  );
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

  const hadOrderVerb = /^(?:please\s+)?(?:add|order|put|need|get|give\s+me|want|buy)\b/i.test(text);
  text = text
    .replace(/^(?:please\s+)?(?:add|order|put|need|get|give\s+me|want|buy)\b\s*/i, '')
    .replace(/\bto\s+(?:my\s+)?(?:the\s+)?order(?:\s+list)?\b/gi, '')
    .trim();

  if (!text) return null;

  let quantity = 1;
  let foundQty = false;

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
    const leadingWordWithUnit = text.match(
      /^([a-z]+)\s+(?:units?\b|boxes?\b|packs?\b|cases?\b|of\b)\s*(.+)$/i
    );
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

export function formatCatalogDisplayName(item: CatalogDocItem): string {
  const full = item.fullName.trim();
  const brand = item.brand.trim();
  if (!brand) return full;
  const normFull = normalizeText(full);
  const normBrand = normalizeText(brand);
  if (!normBrand || normFull.includes(normBrand)) {
    return full;
  }
  return `${brand} — ${full}`;
}

function buildChoiceOptions(
  clause: ParsedOrderClause,
  candidates: CatalogDocItem[]
): { choices: string[]; choiceCommands: Record<string, string> } {
  const displayCounts = new Map<string, number>();
  for (const item of candidates) {
    const key = formatCatalogDisplayName(item).toLowerCase();
    displayCounts.set(key, (displayCounts.get(key) || 0) + 1);
  }

  const choices: string[] = [];
  const choiceCommands: Record<string, string> = {};
  const usedLabels = new Set<string>();

  for (const item of candidates) {
    const baseName = formatCatalogDisplayName(item);
    const needsDept = (displayCounts.get(baseName.toLowerCase()) || 0) > 1;
    const itemLabel = needsDept ? `${baseName} [${item.department}]` : baseName;

    let prefix: string;
    if (clause.mode === 'set' && clause.quantity === 0) {
      prefix = 'Remove';
    } else if (clause.mode === 'set') {
      prefix = `Set ${clause.quantity}`;
    } else {
      prefix = `Add ${clause.quantity}`;
    }

    let fullChoice = `${prefix} • ${itemLabel} (Now: ${item.orderQty})`;
    if (usedLabels.has(fullChoice)) {
      fullChoice = `${prefix} • ${itemLabel} [${item.department}] (Now: ${item.orderQty})`;
    }
    usedLabels.add(fullChoice);
    choices.push(fullChoice);
    choiceCommands[fullChoice] = `select:${item.id}:${clause.mode}:${clause.quantity}`;
  }

  return { choices, choiceCommands };
}

function parseExactChoiceCommand(
  rawCommand: string,
  catalogItems: CatalogDocItem[]
): { item: CatalogDocItem; quantity: number; mode: OrderUpdateMode } | null {
  const trimmed = rawCommand.trim();
  if (!trimmed) return null;

  // Format A: direct itemId token (select:<itemId>:<mode>:<qty>)
  const directMatch = trimmed.match(/^select:([a-zA-Z0-9_-]{1,128}):(increment|set):(\d{1,6})$/);
  if (directMatch) {
    const targetId = directMatch[1];
    const mode = directMatch[2] as OrderUpdateMode;
    const qty = Number.parseInt(directMatch[3], 10);
    if (
      !Number.isFinite(qty) ||
      qty > MAX_QUANTITY ||
      (mode === 'increment' ? qty < 1 : qty < 0)
    ) {
      return null;
    }
    const found = catalogItems.find((item) => item.id === targetId);
    if (found) {
      return { item: found, quantity: qty, mode };
    }
    return null;
  }

  // Format B: tapped human-readable choice string from iPhone Shortcuts Choose from List
  let mode: OrderUpdateMode | null = null;
  let quantity = 0;
  let rawLabel = '';

  const addMatch = trimmed.match(/^Add\s+(\d{1,6})\s*•\s*(.+?)(?:\s*\(Now:\s*\d+\))?$/i);
  const setMatch = trimmed.match(/^Set\s+(\d{1,6})\s*•\s*(.+?)(?:\s*\(Now:\s*\d+\))?$/i);
  const removeMatch = trimmed.match(/^Remove\s*•\s*(.+?)(?:\s*\(Now:\s*\d+\))?$/i);

  if (addMatch) {
    mode = 'increment';
    quantity = Number.parseInt(addMatch[1], 10);
    rawLabel = addMatch[2].trim();
  } else if (setMatch) {
    mode = 'set';
    quantity = Number.parseInt(setMatch[1], 10);
    rawLabel = setMatch[2].trim();
  } else if (removeMatch) {
    mode = 'set';
    quantity = 0;
    rawLabel = removeMatch[1].trim();
  }

  if (!mode || !rawLabel || !Number.isFinite(quantity) || quantity > MAX_QUANTITY) {
    return null;
  }
  if (mode === 'increment' && quantity < 1) return null;
  if (mode === 'set' && quantity < 0) return null;

  let labelPart = rawLabel;
  let deptPart: string | null = null;
  const deptMatch = rawLabel.match(/^(.+?)\s+\[([^\]]+)\]$/);
  if (deptMatch) {
    labelPart = deptMatch[1].trim();
    deptPart = deptMatch[2].trim().toLowerCase();
  }

  const targetLower = labelPart.toLowerCase();
  const targetNorm = normalizeText(labelPart);

  const pool = deptPart
    ? catalogItems.filter((item) => item.department.trim().toLowerCase() === deptPart)
    : catalogItems;
  const searchPool = pool.length > 0 ? pool : catalogItems;

  const exact =
    searchPool.find((item) => formatCatalogDisplayName(item).toLowerCase() === targetLower) ||
    searchPool.find((item) => item.fullName.trim().toLowerCase() === targetLower) ||
    searchPool.find((item) => normalizeText(formatCatalogDisplayName(item)) === targetNorm) ||
    searchPool.find((item) => normalizeText(item.fullName) === targetNorm);

  if (!exact) return null;
  return { item: exact, quantity, mode };
}

export async function handleAgentAddOrderItem(params: {
  authHeader: string | undefined;
  body: unknown;
  clientIp: string;
}): Promise<AgentApiResult> {
  if (!checkRateLimit(params.clientIp || 'unknown')) {
    return {
      status: 429,
      body: {
        error: 'RATE_LIMITED',
        message: 'Too many requests. Please wait a moment and try again.',
      },
    };
  }

  const configuredApiKey = (process.env.STOCKSHEET_AGENT_API_KEY || '').trim();
  const configuredStoreId = (process.env.STOCKSHEET_STORE_ID || '').trim();
  const liveOrderDocId = (process.env.STOCKSHEET_LIVE_ORDER_DOC_ID || 'current').trim() || 'current';

  if (!configuredApiKey || configuredApiKey.length < 16 || !DOC_ID_REGEX.test(configuredStoreId)) {
    return {
      status: 503,
      body: {
        error: 'AGENT_NOT_CONFIGURED',
        message:
          'Server environment variables STOCKSHEET_AGENT_API_KEY (min 16 chars) and STOCKSHEET_STORE_ID must be configured.',
      },
    };
  }

  if (liveOrderDocId !== 'current') {
    return {
      status: 503,
      body: {
        error: 'INVALID_SERVER_CONFIG',
        message: 'STOCKSHEET_LIVE_ORDER_DOC_ID must be set to "current".',
      },
    };
  }

  if (!verifyBearerToken(params.authHeader, configuredApiKey)) {
    return {
      status: 401,
      body: {
        error: 'UNAUTHORIZED',
        message: 'Missing or invalid Bearer API key.',
      },
    };
  }

  if (!isPlainObject(params.body)) {
    return {
      status: 400,
      body: {
        error: 'INVALID_BODY',
        message: 'Request body must be a JSON object.',
      },
    };
  }

  const rawCommand = params.body.command;
  const rawItemId = params.body.itemId;
  const rawQuery = params.body.query;
  const rawQuantity = params.body.quantity;
  const rawMode = params.body.mode;
  const rawDepartment = params.body.department;
  const rawBrand = params.body.brand;

  // Natural-language command mode (ideal for Siri Shortcuts & voice agents):
  // e.g. { "command": "add 2 Backwoods Chocolate and 3 Calypso Strawberry Lemonade" }
  if (rawCommand !== undefined) {
    if (typeof rawCommand !== 'string' || !rawCommand.trim() || rawCommand.trim().length > 500) {
      return {
        status: 400,
        body: {
          error: 'INVALID_COMMAND',
          speech: 'Please say a product name and quantity to order.',
          message: 'command must be a non-empty string up to 500 characters.',
        },
      };
    }

    let db: Firestore;
    try {
      db = getAdminFirestore();
    } catch (err) {
      console.error('Failed to initialize Firebase Admin SDK:', err);
      return {
        status: 503,
        body: {
          error: 'FIREBASE_ADMIN_UNAVAILABLE',
          speech: 'StockSheet database connection is not ready yet.',
          message: 'Server-side Firestore connection is not configured.',
        },
      };
    }

    try {
      const catalog = await loadStoreCatalog(db, configuredStoreId);
      if (!catalog.exists) {
        return {
          status: 404,
          body: {
            error: 'STORE_NOT_FOUND',
            speech: 'Your StockSheet store was not found.',
            message: 'Configured store workspace was not found in Firestore.',
          },
        };
      }

      // First check if this is an exact selection tapped from the iPhone Shortcuts Choose from List menu
      const exactSelection = parseExactChoiceCommand(rawCommand, catalog.items);
      if (exactSelection) {
        const updated = await applyOrderItemUpdate({
          db,
          storeId: configuredStoreId,
          itemId: exactSelection.item.id,
          quantity: exactSelection.quantity,
          mode: exactSelection.mode,
          liveOrderDocId,
        });
        if (!updated) {
          return {
            status: 404,
            body: {
              ok: false,
              error: 'ITEM_NOT_FOUND',
              speech: 'Sorry, that product could not be found in your catalog.',
            },
          };
        }
        const displayName = formatCatalogDisplayName(exactSelection.item);
        const speech =
          updated.newQuantity === 0
            ? `Removed ${displayName} from your order list.`
            : updated.mode === 'set'
              ? `Set ${displayName} to ${updated.newQuantity}.`
              : `Added ${exactSelection.quantity} ${displayName}. Total is now ${updated.newQuantity}.`;

        return {
          status: 200,
          body: {
            ok: true,
            needsChoice: false,
            speech,
            items: [updated],
            unmatched: [],
            ambiguous: [],
          },
        };
      }

      const rawClauses = rawCommand
        .trim()
        .split(/\s*(?:\n|,|\band\b|\bplus\b)\s*/i)
        .map((c) => c.trim())
        .filter(Boolean);

      const parsedClauses = rawClauses
        .map((clause) => parseSingleNaturalOrderClause(clause, catalog.items))
        .filter((c): c is ParsedOrderClause => c !== null)
        .slice(0, 10);

      if (parsedClauses.length === 0) {
        return {
          status: 400,
          body: {
            error: 'UNPARSEABLE_COMMAND',
            speech: 'Sorry, I did not catch a product name. Try saying add 2 Backwoods Chocolate.',
            message: 'Could not extract any product orders from command.',
          },
        };
      }

      const updatedItems: OrderUpdateResult[] = [];
      const unmatched: string[] = [];
      const ambiguous: Array<{ query: string; candidates: Array<{ itemId: string; fullName: string; brand: string }> }> = [];
      const allChoices: string[] = [];
      const allChoiceCommands: Record<string, string> = {};
      const speechLines: string[] = [];

      for (const clause of parsedClauses) {
        const matched = matchCatalogByQuery(catalog.items, clause.query);
        if (matched.status === 'not_found') {
          unmatched.push(clause.query);
          speechLines.push(`Could not find ${clause.query}.`);
          continue;
        }
        if (matched.status === 'ambiguous') {
          ambiguous.push({
            query: clause.query,
            candidates: matched.candidates.map((c) => ({
              itemId: c.id,
              fullName: c.fullName,
              brand: c.brand,
            })),
          });
          const built = buildChoiceOptions(clause, matched.candidates);
          for (const label of built.choices) {
            if (!allChoices.includes(label)) {
              allChoices.push(label);
              allChoiceCommands[label] = built.choiceCommands[label];
            }
          }
          speechLines.push(
            `Found ${matched.candidates.length} matches for ${clause.query}. Pick one from the list.`
          );
          continue;
        }

        const updated = await applyOrderItemUpdate({
          db,
          storeId: configuredStoreId,
          itemId: matched.match!.id,
          quantity: clause.quantity,
          mode: clause.mode,
          liveOrderDocId,
        });
        if (updated) {
          updatedItems.push(updated);
          const displayName = formatCatalogDisplayName(matched.match!);
          if (updated.newQuantity === 0) {
            speechLines.push(`Removed ${displayName} from your order list.`);
          } else if (updated.mode === 'set') {
            speechLines.push(`Set ${displayName} to ${updated.newQuantity}.`);
          } else {
            speechLines.push(
              `Added ${clause.quantity} ${displayName}. Total is now ${updated.newQuantity}.`
            );
          }
        }
      }

      const speech = speechLines.join(' ');
      if (updatedItems.length === 0 && ambiguous.length > 0) {
        return {
          status: 200,
          body: {
            ok: false,
            needsChoice: true,
            error: 'AMBIGUOUS_MATCH',
            speech,
            choices: allChoices,
            choiceCommands: allChoiceCommands,
            ambiguous,
            unmatched,
          },
        };
      }
      if (updatedItems.length === 0) {
        return {
          status: 404,
          body: {
            ok: false,
            needsChoice: false,
            error: 'ITEM_NOT_FOUND',
            speech: speech || 'No matching products were found in your catalog.',
            unmatched,
          },
        };
      }

      const responseBody: Record<string, unknown> = {
        ok: true,
        needsChoice: allChoices.length > 0,
        speech,
        items: updatedItems,
        unmatched,
        ambiguous,
      };
      if (allChoices.length > 0) {
        responseBody.choices = allChoices;
        responseBody.choiceCommands = allChoiceCommands;
      }

      return {
        status: 200,
        body: responseBody,
      };
    } catch (err) {
      if (isQuotaExceededError(err)) {
        return {
          status: 429,
          body: {
            error: 'FIRESTORE_QUOTA_EXCEEDED',
            speech:
              'StockSheet hit today’s free Firestore database limit. It resets at midnight Pacific Time, or upgrade your database in Firebase Console.',
            message: 'Firestore daily free-tier quota exceeded.',
          },
        };
      }
      if (isPermissionDeniedError(err)) {
        return {
          status: 503,
          body: {
            error: 'FIRESTORE_PERMISSION_DENIED',
            speech: 'StockSheet does not have Firestore permission yet.',
            message: 'Grant roles/datastore.user in Google Cloud IAM.',
          },
        };
      }
      console.error('Unexpected error on /api/agent/add-order-item (command mode):', err);
      return {
        status: 500,
        body: {
          error: 'INTERNAL_SERVER_ERROR',
          speech: 'Sorry, something went wrong updating StockSheet.',
          message: 'Failed to update the live order list.',
        },
      };
    }
  }

  let mode: OrderUpdateMode = 'increment';
  if (rawMode !== undefined) {
    if (rawMode !== 'increment' && rawMode !== 'set') {
      return {
        status: 400,
        body: {
          error: 'INVALID_MODE',
          message: 'mode must be either "increment" or "set".',
        },
      };
    }
    mode = rawMode;
  }

  if (
    typeof rawQuantity !== 'number' ||
    !Number.isInteger(rawQuantity) ||
    rawQuantity > MAX_QUANTITY ||
    (mode === 'increment' ? rawQuantity < 1 : rawQuantity < 0)
  ) {
    return {
      status: 400,
      body: {
        error: 'INVALID_QUANTITY',
        message:
          mode === 'increment'
            ? `quantity must be an integer between 1 and ${MAX_QUANTITY} when mode is "increment".`
            : `quantity must be an integer between 0 and ${MAX_QUANTITY} when mode is "set".`,
      },
    };
  }

  let itemId: string | null = null;
  if (rawItemId !== undefined) {
    if (typeof rawItemId !== 'string' || !rawItemId.trim() || rawItemId.trim().length > 128) {
      return {
        status: 400,
        body: {
          error: 'INVALID_ITEM_ID',
          message: 'itemId must be a non-empty string up to 128 characters.',
        },
      };
    }
    const candidateId = rawItemId.trim();
    if (!DOC_ID_REGEX.test(candidateId)) {
      return {
        status: 400,
        body: {
          error: 'INVALID_ITEM_ID',
          message: 'itemId may only contain letters, numbers, underscores, and hyphens.',
        },
      };
    }
    itemId = candidateId;
  }

  let queryText: string | null = null;
  if (rawQuery !== undefined) {
    if (typeof rawQuery !== 'string' || !rawQuery.trim() || rawQuery.trim().length > 200) {
      return {
        status: 400,
        body: {
          error: 'INVALID_QUERY',
          message: 'query must be a non-empty string up to 200 characters.',
        },
      };
    }
    queryText = rawQuery.trim();
  }

  if (!itemId && !queryText) {
    return {
      status: 400,
      body: {
        error: 'MISSING_TARGET',
        message: 'Provide either itemId or query to identify the catalog product.',
      },
    };
  }

  let departmentFilter: string | null = null;
  if (rawDepartment !== undefined) {
    if (typeof rawDepartment !== 'string' || rawDepartment.trim().length > 120) {
      return {
        status: 400,
        body: {
          error: 'INVALID_DEPARTMENT',
          message: 'department must be a string up to 120 characters.',
        },
      };
    }
    departmentFilter = rawDepartment.trim() || null;
  }

  let brandFilter: string | null = null;
  if (rawBrand !== undefined) {
    if (typeof rawBrand !== 'string' || rawBrand.trim().length > 120) {
      return {
        status: 400,
        body: {
          error: 'INVALID_BRAND',
          message: 'brand must be a string up to 120 characters.',
        },
      };
    }
    brandFilter = rawBrand.trim() || null;
  }

  let db: Firestore;
  try {
    db = getAdminFirestore();
  } catch (err) {
    console.error('Failed to initialize Firebase Admin SDK:', err);
    return {
      status: 503,
      body: {
        error: 'FIREBASE_ADMIN_UNAVAILABLE',
        message: 'Server-side Firestore connection is not configured.',
      },
    };
  }

  try {
    let resolvedDocId: string | null = null;

    if (itemId) {
      const storeRef = db.collection('stores').doc(configuredStoreId);
      const storeSnap = await storeRef.get();
      if (!storeSnap.exists) {
        return {
          status: 404,
          body: {
            error: 'STORE_NOT_FOUND',
            message: 'Configured store workspace was not found in Firestore.',
          },
        };
      }
      const safeId = sanitizeDocId(itemId, 'sku');
      const directSnap = await storeRef.collection('items').doc(safeId).get();
      if (!directSnap.exists) {
        return {
          status: 404,
          body: {
            error: 'ITEM_NOT_FOUND',
            message: `No catalog item found with itemId "${safeId}".`,
          },
        };
      }
      resolvedDocId = safeId;
    } else if (queryText) {
      const catalog = await loadStoreCatalog(db, configuredStoreId);
      if (!catalog.exists) {
        return {
          status: 404,
          body: {
            error: 'STORE_NOT_FOUND',
            message: 'Configured store workspace was not found in Firestore.',
          },
        };
      }

      const matched = matchCatalogByQuery(catalog.items, queryText, {
        departmentFilter,
        brandFilter,
      });

      if (matched.status === 'not_found') {
        return {
          status: 404,
          body: {
            error: 'ITEM_NOT_FOUND',
            message: `No catalog item matched "${queryText}".`,
          },
        };
      }

      if (matched.status === 'ambiguous') {
        return {
          status: 409,
          body: {
            error: 'AMBIGUOUS_MATCH',
            message: `Multiple products matched "${queryText}". Retry with a specific itemId or a more exact query.`,
            candidates: matched.candidates.map((item) => ({
              itemId: item.id,
              fullName: item.fullName,
              flavor: item.flavor,
              brand: item.brand,
              department: item.department,
              currentOrderQty: item.orderQty,
            })),
          },
        };
      }

      resolvedDocId = matched.match!.id;
    }

    if (!resolvedDocId) {
      return {
        status: 404,
        body: {
          error: 'ITEM_NOT_FOUND',
          message: 'Could not resolve target catalog item.',
        },
      };
    }

    const txResult = await applyOrderItemUpdate({
      db,
      storeId: configuredStoreId,
      itemId: resolvedDocId,
      quantity: rawQuantity,
      mode,
      liveOrderDocId,
    });

    if (!txResult) {
      return {
        status: 404,
        body: {
          error: 'ITEM_NOT_FOUND',
          message: `Catalog item "${resolvedDocId}" no longer exists.`,
        },
      };
    }

    const speech =
      txResult.newQuantity === 0
        ? `Removed ${txResult.fullName} from your order list.`
        : txResult.mode === 'set'
          ? `Set ${txResult.fullName} to ${txResult.newQuantity}.`
          : `Added ${rawQuantity} ${txResult.fullName}. Total is now ${txResult.newQuantity}.`;

    return {
      status: 200,
      body: {
        ok: true,
        speech,
        item: txResult,
      },
    };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      console.error('Firestore RESOURCE_EXHAUSTED on /api/agent/add-order-item:', err);
      return {
        status: 429,
        body: {
          error: 'FIRESTORE_QUOTA_EXCEEDED',
          speech:
            'StockSheet hit today’s free Firestore database limit. It resets at midnight Pacific Time, or upgrade your database in Firebase Console.',
          message: 'Firestore daily free-tier quota exceeded.',
        },
      };
    }
    if (isPermissionDeniedError(err)) {
      console.error('Firestore PERMISSION_DENIED on /api/agent/add-order-item:', err);
      return {
        status: 503,
        body: {
          error: 'FIRESTORE_PERMISSION_DENIED',
          message:
            'The server runtime service account does not have Firestore access yet. Grant roles/datastore.user in Google Cloud IAM.',
        },
      };
    }
    console.error('Unexpected error on /api/agent/add-order-item:', err);
    return {
      status: 500,
      body: {
        error: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to update the live order list.',
      },
    };
  }
}
