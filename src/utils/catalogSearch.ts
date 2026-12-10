import type { InventoryItem } from '../types/inventory';

export interface LocalMatchedOrderItem {
  itemId: string;
  fullName: string;
  flavor: string;
  department: string;
  subcategory: string;
  quantity: number;
}

export interface LocalSearchResult {
  exactMatches: LocalMatchedOrderItem[];
  suggestions: LocalMatchedOrderItem[];
  unmatched: string[];
  isOrderCommand: boolean;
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
  twentyfive: 25,
  thirty: 30,
  forty: 40,
  fifty: 50,
  dozen: 12,
};

const ORDER_VERB_REGEX = /^(?:please\s+)?(?:add|order|put|need|get|give\s+me|want|buy)\b/i;
const SEARCH_VERB_REGEX = /^(?:please\s+)?(?:search|find|show|look\s*up|lookup)\s+(?:for\s+)?/i;

const FILLER_WORDS = new Set([
  'add',
  'order',
  'put',
  'need',
  'get',
  'please',
  'search',
  'find',
  'show',
  'lookup',
  'for',
  'to',
  'the',
  'my',
  'list',
  'cart',
  'of',
  'unit',
  'units',
  'box',
  'boxes',
  'pack',
  'packs',
  'case',
  'cases',
  'piece',
  'pieces',
  'pcs',
]);

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenize(raw: string): string[] {
  const norm = normalizeText(raw);
  return norm ? norm.split(/\s+/).filter(Boolean) : [];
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
      if (a.length > b.length) {
        i++;
      } else if (b.length > a.length) {
        j++;
      } else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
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

function scoreCatalogItem(
  item: InventoryItem,
  normQuery: string,
  queryTokens: string[]
): number {
  if (!normQuery || queryTokens.length === 0) return 0;

  const normFull = normalizeText(item.fullName);
  const normFlavor = normalizeText(item.flavor);
  const normBrand = normalizeText(item.brand);
  const normDept = normalizeText(item.department);
  const normNotes = normalizeText(item.notes ?? '');
  const combined = `${normBrand} ${normFlavor} ${normFull} ${normDept} ${normNotes}`.trim();
  const compactCombined = combined.replace(/\s+/g, '');
  const compactQuery = normQuery.replace(/\s+/g, '');
  const combinedTokens = combined.split(/\s+/).filter(Boolean);

  if (normFull === normQuery) return 1000;
  if (normFlavor === normQuery || normBrand === normQuery) return 900;
  if (`${normBrand} ${normFlavor}`.trim() === normQuery) return 960;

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
    } else if (combinedTokens.some((ct) => ct.startsWith(qt) || (stem !== qt && ct.startsWith(stem)))) {
      matchedTokens++;
      score += 55;
    } else if (combined.includes(qt) || compactCombined.includes(qt) || (stem !== qt && combined.includes(stem))) {
      matchedTokens++;
      score += 42;
    } else if (qt.length >= 4 && combinedTokens.some((ct) => ct.length >= 4 && isWithinOneEdit(qt, ct))) {
      matchedTokens++;
      score += 30;
    }
  }

  if (matchedTokens === 0) return 0;

  // All tokens matched -> strong boost
  if (matchedTokens === tokensToScore.length) {
    score += 240 + exactTokenHits * 15;
  } else if (tokensToScore.length >= 2) {
    // Require at least half the tokens to match for multi-word queries unless substring already hit
    const ratio = matchedTokens / tokensToScore.length;
    if (ratio < 0.5 && score < 120) return 0;
    score = Math.round(score * ratio);
  }

  return score;
}

function toMatchedItem(item: InventoryItem, quantity: number): LocalMatchedOrderItem {
  return {
    itemId: item.id,
    fullName: item.fullName,
    flavor: item.flavor,
    department: item.department,
    subcategory: item.brand,
    quantity: Math.max(1, Math.min(9999, Math.floor(quantity || 1))),
  };
}

/**
 * Instant regular catalog search across product name, flavor, subcategory, and category.
 */
export function searchCatalogLocal(
  rawQuery: string,
  catalogItems: InventoryItem[],
  maxResults = 40
): LocalMatchedOrderItem[] {
  const cleaned = rawQuery.trim().replace(SEARCH_VERB_REGEX, '').trim();
  const normQuery = normalizeText(cleaned);
  const queryTokens = tokenize(cleaned);
  if (!normQuery || queryTokens.length === 0) return [];

  const scored: Array<{ item: InventoryItem; score: number }> = [];
  for (const item of catalogItems) {
    const score = scoreCatalogItem(item, normQuery, queryTokens);
    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.fullName.localeCompare(b.item.fullName);
  });

  return scored.slice(0, maxResults).map((entry) => toMatchedItem(entry.item, 1));
}

function extractClauseQuantityAndQuery(
  clause: string,
  catalogItems: InventoryItem[]
): {
  quantity: number;
  productQuery: string;
  hasExplicitQty: boolean;
  hasOrderVerb: boolean;
} {
  let text = clause.trim();
  const hasOrderVerb = ORDER_VERB_REGEX.test(text);
  text = text.replace(ORDER_VERB_REGEX, '').replace(SEARCH_VERB_REGEX, '').trim();
  text = text.replace(/\bto\s+(?:my\s+)?(?:the\s+)?order\s+list\b/gi, '').trim();

  let quantity = 1;
  let hasExplicitQty = false;

  // Leading numeric quantity: "3 Cali 20K", "3x Backwoods", "x3 Gatorade"
  const leadingNum = text.match(/^(?:x\s*)?(\d{1,4})\s*(?:x\b|units?\b|boxes?\b|packs?\b|cases?\b|pcs?\b|of\b)?\s+(.+)$/i);
  if (leadingNum) {
    const parsed = Number.parseInt(leadingNum[1], 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 9999) {
      quantity = parsed;
      hasExplicitQty = true;
      text = leadingNum[2].trim();
    }
  } else {
    // Leading number word: "two Backwoods", "three Gatorade"
    // Avoid misparsing real product names like "Two Apples" as a quantity unless an order verb
    // or explicit unit word is present, or the unstripped phrase has no direct catalog match.
    const leadingWordWithUnit = text.match(/^([a-z]+)\s+(?:units?\b|boxes?\b|packs?\b|cases?\b|of\b)\s*(.+)$/i);
    const leadingWordPlain = text.match(/^([a-z]+)\s+(.+)$/i);
    if (leadingWordWithUnit) {
      const wordVal = NUMBER_WORDS[leadingWordWithUnit[1].toLowerCase()];
      if (wordVal && leadingWordWithUnit[2].trim()) {
        quantity = wordVal;
        hasExplicitQty = true;
        text = leadingWordWithUnit[2].trim();
      }
    } else if (leadingWordPlain) {
      const wordVal = NUMBER_WORDS[leadingWordPlain[1].toLowerCase()];
      if (wordVal && leadingWordPlain[2].trim()) {
        const directNorm = normalizeText(text);
        const directMatchExists =
          !hasOrderVerb &&
          catalogItems.some((item) => {
            const full = normalizeText(item.fullName);
            const flav = normalizeText(item.flavor);
            return full.includes(directNorm) || flav.includes(directNorm);
          });
        if (!directMatchExists) {
          quantity = wordVal;
          hasExplicitQty = true;
          text = leadingWordPlain[2].trim();
        }
      }
    }
  }

  // Trailing quantity: "Cali 20K x3" or "Backwoods 2 boxes"
  if (!hasExplicitQty) {
    const trailingNum = text.match(/^(.+?)\s+(?:x\s*(\d{1,4})|(\d{1,4})\s*(?:units?|boxes?|packs?|cases?|pcs?))$/i);
    if (trailingNum) {
      const parsed = Number.parseInt(trailingNum[2] || trailingNum[3], 10);
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 9999) {
        quantity = parsed;
        hasExplicitQty = true;
        text = trailingNum[1].trim();
      }
    }
  }

  return {
    quantity,
    productQuery: text,
    hasExplicitQty,
    hasOrderVerb,
  };
}

/**
 * Local voice & command parser that works with zero API keys (fallback for DeepSeek and
 * primary engine for regular search). Supports commands like "Add 3 Cali 20K Baja Blast"
 * as well as plain keyword search like "Frozen" or "Backwoods".
 */
export function parseLocalVoiceOrCommand(
  rawInput: string,
  catalogItems: InventoryItem[]
): LocalSearchResult {
  const clean = rawInput.trim();
  if (!clean) {
    return { exactMatches: [], suggestions: [], unmatched: [], isOrderCommand: false };
  }

  const isOrderCommand = ORDER_VERB_REGEX.test(clean);
  const clauses = isOrderCommand
    ? clean
        .split(/\s*(?:,|\band\b|\bplus\b)\s*/i)
        .map((c) => c.trim())
        .filter(Boolean)
    : [clean];

  const exactMatches: LocalMatchedOrderItem[] = [];
  const suggestions: LocalMatchedOrderItem[] = [];
  const unmatched: string[] = [];
  const seenIds = new Set<string>();
  let anyExplicitQty = false;

  for (const clause of clauses) {
    const { quantity, productQuery, hasExplicitQty, hasOrderVerb } =
      extractClauseQuantityAndQuery(clause, catalogItems);
    if (hasExplicitQty) anyExplicitQty = true;

    const rawTokens = tokenize(productQuery);
    const filteredTokens = rawTokens.filter((t) => !FILLER_WORDS.has(t));
    const queryTokens = filteredTokens.length > 0 ? filteredTokens : rawTokens;
    const normQuery = queryTokens.join(' ');

    if (!normQuery) continue;

    const scored: Array<{ item: InventoryItem; score: number }> = [];
    for (const item of catalogItems) {
      const score = scoreCatalogItem(item, normQuery, queryTokens);
      if (score > 0) {
        scored.push({ item, score });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.item.fullName.localeCompare(b.item.fullName);
    });

    if (scored.length === 0) {
      unmatched.push(productQuery || clause);
      continue;
    }

    const top = scored[0];
    const second = scored[1];
    const isClearSingleExact =
      (isOrderCommand || hasOrderVerb || hasExplicitQty) &&
      (top.score >= 880 ||
        (scored.length === 1 && top.score >= 280) ||
        (second && top.score >= 420 && top.score - second.score >= 160));

    if (isClearSingleExact) {
      if (!seenIds.has(top.item.id)) {
        seenIds.add(top.item.id);
        exactMatches.push(toMatchedItem(top.item, quantity));
      }
      for (const extra of scored.slice(1, 8)) {
        if (!seenIds.has(extra.item.id) && extra.score >= 180) {
          seenIds.add(extra.item.id);
          suggestions.push(toMatchedItem(extra.item, quantity));
        }
      }
    } else {
      for (const entry of scored.slice(0, 40)) {
        if (!seenIds.has(entry.item.id)) {
          seenIds.add(entry.item.id);
          suggestions.push(toMatchedItem(entry.item, quantity));
        }
      }
    }
  }

  return {
    exactMatches,
    suggestions,
    unmatched,
    isOrderCommand: isOrderCommand || anyExplicitQty,
  };
}
