import type {
  BrandSummary,
  DepartmentSummary,
  InventoryItem,
  OrderRecord,
  OrderRecordItem,
  ParsedSheetResult,
  SortDirection,
  SortField,
  StatusFilter,
  StockStatus,
} from '../types/inventory';

/**
 * Splits a single CSV line respecting quoted fields and escaped quotes.
 */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes) {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else if (current.length === 0) {
        inQuotes = true;
      } else {
        // Literal quote inside an unquoted field (e.g., 12" Glass Bong)
        current += '"';
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

/**
 * Escapes a value for safe CSV serialization.
 */
export function escapeCsvField(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Normalizes a brand or department header to a consistent display label.
 */
function normalizeHeader(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/**
 * Produces a canonical comparison key ignoring case, extra spaces, commas, dashes, and punctuation
 * while keeping numeric decimals (e.g. "3.5g" vs "35g") distinct.
 */
export function canonicalKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Builds a canonical deduplication key for a product inside its category + subcategory.
 */
export function canonicalProductKey(
  department: string,
  brand: string,
  fullName: string,
  flavor?: string
): string {
  const effectiveFlavor = (flavor && flavor.trim()) || extractFlavorName(fullName, brand);
  return `${canonicalKey(department)}::${canonicalKey(brand)}::${canonicalKey(effectiveFlavor)}`;
}

/**
 * Extracts a concise flavor/item name by stripping the leading brand prefix when present.
 */
export function extractFlavorName(fullName: string, brand: string): string {
  const trimmedFull = fullName.trim();
  const trimmedBrand = brand.trim();
  if (!trimmedBrand) return trimmedFull;

  // Handle em-dash / en-dash / hyphen separators (e.g., "Geek Bar Pulse 2 — Blue Razz Hubba")
  const dashMatch = trimmedFull.match(/^.+?\s+[—–-]\s+(.+)$/);
  if (dashMatch && dashMatch[1]) {
    // Only strip prefix when the left side looks like a product line/brand rather than a full description
    const leftSide = trimmedFull.slice(0, trimmedFull.indexOf(dashMatch[1])).trim();
    if (
      leftSide.toLowerCase().includes(trimmedBrand.toLowerCase().split(' ')[0]) ||
      trimmedFull.includes('—')
    ) {
      return dashMatch[1].trim();
    }
  }

  // Try stripping exact brand prefix case-insensitively
  const lowerFull = trimmedFull.toLowerCase();
  const lowerBrand = trimmedBrand.toLowerCase();
  if (lowerFull.startsWith(lowerBrand)) {
    const rest = trimmedFull.slice(trimmedBrand.length).replace(/^[\s—–-]+/, '').trim();
    if (rest) return rest;
  }

  // Handle brand headers with capacity suffix that items omit (e.g., "Cali XLT 40K" vs "Cali XLT Baja Blast")
  const brandWithoutSpec = trimmedBrand.replace(/\s+\d+[kK]$/, '').trim();
  if (
    brandWithoutSpec &&
    brandWithoutSpec.toLowerCase() !== lowerBrand &&
    lowerFull.startsWith(brandWithoutSpec.toLowerCase())
  ) {
    const rest = trimmedFull.slice(brandWithoutSpec.length).replace(/^[\s—–-]+/, '').trim();
    if (rest) return rest;
  }

  return trimmedFull;
}

/**
 * Builds a deterministic URL-safe SKU identifier from department, brand, and product name.
 */
export function makeItemId(brand: string, fullName: string, department = 'VAPES'): string {
  const raw = `${department}::${brand}::${fullName}`;
  const key = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const full = `sku-${key || 'item'}`;
  if (full.length <= 120) {
    return full;
  }
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${full.slice(0, 108)}-${(hash >>> 0).toString(36)}`;
}

/**
 * Strips leading empty columns when an Excel tab starts in column B/C instead of column A.
 */
function stripLeadingEmptyColumns(rows: string[][]): string[][] {
  let minNonEmptyCol = Infinity;
  for (const r of rows) {
    for (let c = 0; c < r.length; c++) {
      if ((r[c] ?? '').trim().length > 0) {
        if (c < minNonEmptyCol) minNonEmptyCol = c;
        break;
      }
    }
  }
  if (!Number.isFinite(minNonEmptyCol) || minNonEmptyCol === 0) return rows;
  return rows.map((r) => r.slice(minNonEmptyCol));
}

function isLikelyAllCapsHeading(text: string): boolean {
  const letters = text.replace(/[^a-zA-Z]/g, '');
  return letters.length >= 2 && letters === letters.toUpperCase();
}

function sharesPrefixWithHeader(candidateHeader: string, nextRowText: string): boolean {
  const cleanHeader = candidateHeader.toLowerCase().trim();
  const cleanNext = nextRowText.toLowerCase().trim();
  if (!cleanHeader || !cleanNext) return false;
  if (cleanNext.startsWith(cleanHeader)) return true;
  const withoutSpec = cleanHeader.replace(/\s+\d+[kK%]?$/, '').trim();
  if (withoutSpec.length >= 3 && cleanNext.startsWith(withoutSpec)) return true;
  const firstWord = cleanHeader.split(/\s+/)[0];
  if (firstWord.length >= 3 && cleanNext.startsWith(`${firstWord} `)) return true;
  return false;
}

/**
 * Parses either:
 * 1) Standard tabular CSV with headers (Department/Category, Brand/Subcategory, Product/Flavor, Need to Order, Notes)
 * 2) Simple 2-column tabular CSV (Product/Item + Order/Qty)
 * 3) Grouped multi-brand Order_List CSV or flat product list (user's spreadsheet tab formats)
 */
export function parseOrderListCsv(
  csvText: string,
  timestamp = new Date().toISOString(),
  defaultDepartment = 'VAPES'
): ParsedSheetResult {
  const rawLines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/);
  const rows = stripLeadingEmptyColumns(rawLines.map(parseCsvLine));

  const firstNonEmptyIdx = rows.findIndex((r) => r.some((cell) => cell.length > 0));
  if (firstNonEmptyIdx === -1) {
    return { items: [], brands: [], departments: [], duplicatesMerged: 0 };
  }

  const headerRow = rows[firstNonEmptyIdx].map((c) => c.toLowerCase().trim());
  const hasBrandHeader =
    headerRow.includes('brand') ||
    headerRow.includes('brand line') ||
    headerRow.includes('subcategory') ||
    headerRow.includes('sub-category') ||
    headerRow.includes('category');
  const hasProductHeader =
    headerRow.includes('product') ||
    headerRow.includes('products') ||
    headerRow.includes('flavor') ||
    headerRow.includes('item') ||
    headerRow.includes('items') ||
    headerRow.includes('name') ||
    headerRow.includes('product name') ||
    headerRow.includes('sku');
  const hasMetricHeader =
    headerRow.includes('need to order') ||
    headerRow.includes('order qty') ||
    headerRow.includes('order') ||
    headerRow.includes('to order') ||
    headerRow.includes('qty') ||
    headerRow.includes('quantity') ||
    headerRow.includes('on hand') ||
    headerRow.includes('stock') ||
    headerRow.includes('notes');

  const isTabular = hasProductHeader && (hasBrandHeader || hasMetricHeader);

  if (isTabular) {
    return parseTabularCsv(rows.slice(firstNonEmptyIdx), timestamp, defaultDepartment);
  }

  return parseGroupedOrderListCsv(rows, timestamp, defaultDepartment);
}

function parseTabularCsv(
  rows: string[][],
  timestamp: string,
  defaultDepartment: string
): ParsedSheetResult {
  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const hasExplicitSubcat =
    headers.includes('subcategory') ||
    headers.includes('sub-category') ||
    headers.includes('brand') ||
    headers.includes('brand line');
  const deptIdx = headers.findIndex(
    (h) =>
      h === 'department' ||
      h === 'tab' ||
      h === 'sheet' ||
      (h === 'category' && hasExplicitSubcat)
  );
  const brandIdx = headers.findIndex(
    (h) =>
      h === 'subcategory' ||
      h === 'sub-category' ||
      h === 'brand' ||
      h === 'brand line' ||
      (!hasExplicitSubcat && h === 'category')
  );
  const fullNameIdx = headers.findIndex(
    (h) =>
      h === 'product' ||
      h === 'products' ||
      h === 'item' ||
      h === 'items' ||
      h === 'name' ||
      h === 'product name' ||
      h === 'full name' ||
      h === 'sku'
  );
  const flavorIdx = headers.findIndex((h) => h === 'flavor');
  const hasExplicitOrderCol = headers.some(
    (h) => h === 'need to order' || h === 'order qty' || h === 'order' || h === 'to order'
  );
  const onHandIdx = headers.findIndex(
    (h) =>
      h === 'on hand' ||
      h === 'stock' ||
      h === 'in stock' ||
      (hasExplicitOrderCol && h === 'quantity')
  );
  const parIdx = headers.findIndex((h) => h === 'par' || h === 'par level' || h === 'reorder point');
  const orderIdx = headers.findIndex(
    (h) =>
      h === 'need to order' ||
      h === 'order qty' ||
      h === 'order' ||
      h === 'to order' ||
      h === 'qty' ||
      (!hasExplicitOrderCol && h === 'quantity')
  );
  const notesIdx = headers.findIndex((h) => h === 'notes' || h === 'note');

  const deptOrder: string[] = [];
  const canonicalDeptLabel = new Map<string, string>();
  const brandOrder: string[] = [];
  const canonicalBrandLabel = new Map<string, string>();
  const itemMap = new Map<string, InventoryItem>();
  let duplicatesMerged = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const rawDept = normalizeHeader((deptIdx >= 0 ? r[deptIdx] : '') || defaultDepartment);
    const deptKey = canonicalKey(rawDept);
    const department = canonicalDeptLabel.get(deptKey) ?? rawDept;

    const rawBrand = normalizeHeader((brandIdx >= 0 ? r[brandIdx] : '') || 'General');
    const brandKey = canonicalKey(rawBrand);
    const brand = canonicalBrandLabel.get(brandKey) ?? rawBrand;

    const rawName = (r[fullNameIdx] ?? r[flavorIdx] ?? '').trim();
    if (!rawName) continue;

    if (!canonicalDeptLabel.has(deptKey)) {
      canonicalDeptLabel.set(deptKey, department);
      deptOrder.push(department);
    }
    if (!canonicalBrandLabel.has(brandKey)) {
      canonicalBrandLabel.set(brandKey, brand);
      brandOrder.push(brand);
    }

    const onHand = parseNonNegativeInt(r[onHandIdx]);
    const parLevel = parseNonNegativeInt(r[parIdx]);
    const orderQty = parseNonNegativeInt(r[orderIdx]);
    const notes = notesIdx >= 0 ? (r[notesIdx] ?? '').trim() : '';
    const flavor = flavorIdx >= 0 && r[flavorIdx] ? r[flavorIdx].trim() : extractFlavorName(rawName, brand);
    const dedupeKey = canonicalProductKey(department, brand, rawName, flavor);

    const existing = itemMap.get(dedupeKey);
    if (existing) {
      duplicatesMerged++;
      existing.onHand = Math.max(existing.onHand, onHand);
      existing.parLevel = Math.max(existing.parLevel, parLevel);
      existing.orderQty = Math.max(existing.orderQty, orderQty);
      if (notes && !existing.notes) existing.notes = notes;
    } else {
      itemMap.set(dedupeKey, {
        id: makeItemId(brand, rawName, department),
        department,
        brand,
        fullName: rawName,
        flavor,
        onHand,
        parLevel,
        orderQty,
        notes: notes || undefined,
        updatedAt: timestamp,
      });
    }
  }

  return {
    items: Array.from(itemMap.values()),
    brands: brandOrder,
    departments: deptOrder,
    duplicatesMerged,
  };
}

function parseGroupedOrderListCsv(
  rows: string[][],
  timestamp: string,
  defaultDepartment: string
): ParsedSheetResult {
  const department = normalizeHeader(defaultDepartment || 'VAPES');
  const brandOrder: string[] = [];
  const canonicalBrandLabel = new Map<string, string>();
  const itemMap = new Map<string, InventoryItem>();
  let currentBrand = '';
  let currentBrandHasItems = false;
  let prevWasEmptyOrHeader = true;
  let sawSectionMarker = false;
  let duplicatesMerged = 0;

  const sideOrderMap = new Map<string, number>();

  // Pre-scan blocks separated by blank lines to distinguish grouped layouts from flat lists
  let multiRowBlocks = 0;
  let currentBlockLen = 0;
  for (const r of rows) {
    const c0 = (r[0] ?? '').trim();
    const upper = c0.toUpperCase();
    if (!c0 || upper === 'BRANDS' || upper === 'CATEGORY' || upper === 'SUBCATEGORY' || upper === 'ITEMS') {
      if (currentBlockLen >= 2) multiRowBlocks++;
      currentBlockLen = 0;
    } else {
      currentBlockLen++;
    }
  }
  if (currentBlockLen >= 2) multiRowBlocks++;
  const looksLikeGroupedSheet = multiRowBlocks >= 2;

  const findNextNonEmpty = (startIdx: number): { index: number; col0: string; col1: string; gap: number } | null => {
    let gap = 0;
    for (let j = startIdx; j < rows.length; j++) {
      const c0 = (rows[j][0] ?? '').trim();
      const upper = c0.toUpperCase();
      if (!c0 || upper === 'BRANDS' || upper === 'CATEGORY' || upper === 'SUBCATEGORY' || upper === 'ITEMS') {
        gap++;
        continue;
      }
      return { index: j, col0: c0, col1: (rows[j][1] ?? '').trim(), gap };
    }
    return null;
  };

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const col0 = (r[0] ?? '').trim();
    const col1 = (r[1] ?? '').trim();
    const col2 = (r[2] ?? '').trim();
    const col3 = (r[3] ?? '').trim();

    if (col2 && col2.toUpperCase() !== 'NEED TO ORDER') {
      const sideQty = parseNonNegativeInt(col3);
      if (sideQty > 0) {
        sideOrderMap.set(col2.toLowerCase(), Math.max(sideOrderMap.get(col2.toLowerCase()) ?? 0, sideQty));
      }
    }

    if (!col0) {
      prevWasEmptyOrHeader = true;
      continue;
    }

    const upper0 = col0.toUpperCase();
    if (upper0 === 'BRANDS' || upper0 === 'CATEGORY' || upper0 === 'SUBCATEGORY' || upper0 === 'ITEMS') {
      sawSectionMarker = true;
      prevWasEmptyOrHeader = true;
      continue;
    }

    let treatAsHeader = false;
    if (col2.toUpperCase() === 'NEED TO ORDER') {
      treatAsHeader = true;
    } else if (!col1 && prevWasEmptyOrHeader && (!currentBrand || currentBrandHasItems)) {
      const next = findNextNonEmpty(i + 1);
      if (next) {
        const nextSharesPrefix = sharesPrefixWithHeader(col0, next.col0);
        const immediatelyFollowed = next.gap === 0;
        const followedAfterSingleBlank = next.gap === 1;
        const nextBlockHasMore =
          followedAfterSingleBlank &&
          next.index + 1 < rows.length &&
          (rows[next.index + 1][0] ?? '').trim().length > 0;

        if (immediatelyFollowed) {
          treatAsHeader =
            sawSectionMarker ||
            looksLikeGroupedSheet ||
            isLikelyAllCapsHeading(col0) ||
            nextSharesPrefix;
        } else if (followedAfterSingleBlank && (nextSharesPrefix || (nextBlockHasMore && (sawSectionMarker || isLikelyAllCapsHeading(col0))))) {
          treatAsHeader = true;
        }
      }
    }

    if (treatAsHeader) {
      const normalized = normalizeHeader(col0);
      const bKey = canonicalKey(normalized);
      const existingBrandLabel = canonicalBrandLabel.get(bKey);
      currentBrand = existingBrandLabel ?? normalized;
      currentBrandHasItems = false;
      if (!existingBrandLabel) {
        canonicalBrandLabel.set(bKey, currentBrand);
        brandOrder.push(currentBrand);
      }
      prevWasEmptyOrHeader = false;
      continue;
    }

    const rawBrand = currentBrand || 'General';
    const bKey = canonicalKey(rawBrand);
    const brand = canonicalBrandLabel.get(bKey) ?? rawBrand;
    if (!canonicalBrandLabel.has(bKey)) {
      canonicalBrandLabel.set(bKey, brand);
      brandOrder.push(brand);
    }

    const orderQty = parseNonNegativeInt(col1);
    const flavor = extractFlavorName(col0, brand);
    const dedupeKey = canonicalProductKey(department, brand, col0, flavor);
    const existing = itemMap.get(dedupeKey);

    if (existing) {
      duplicatesMerged++;
      if (col0 !== existing.fullName && /[A-Z]/.test(col0) && !existing.fullName.includes('20K') && col0.includes('20K')) {
        existing.fullName = col0;
        existing.flavor = extractFlavorName(col0, brand);
      }
      existing.orderQty = Math.max(existing.orderQty, orderQty);
    } else {
      itemMap.set(dedupeKey, {
        id: makeItemId(brand, col0, department),
        department,
        brand,
        fullName: col0,
        flavor,
        onHand: 0,
        parLevel: 0,
        orderQty,
        updatedAt: timestamp,
      });
    }
    currentBrandHasItems = true;
    prevWasEmptyOrHeader = false;
  }

  for (const item of itemMap.values()) {
    const sideQty = sideOrderMap.get(item.fullName.toLowerCase());
    if (sideQty && sideQty > item.orderQty) {
      item.orderQty = sideQty;
    }
  }

  return {
    items: Array.from(itemMap.values()),
    brands: brandOrder,
    departments: itemMap.size > 0 ? [department] : [],
    duplicatesMerged,
  };
}

export function parseNonNegativeInt(raw: string | number | undefined): number {
  if (raw === undefined || raw === null || raw === '') return 0;
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

/**
 * Evaluates honest inventory status without fabricating alerts on uncounted items.
 */
export function getStockStatus(item: InventoryItem): StockStatus {
  if (item.onHand > 0) {
    if (item.parLevel > 0 && item.onHand < item.parLevel) {
      return 'low';
    }
    return 'in_stock';
  }
  if (item.orderQty > 0 || item.parLevel > 0) {
    return 'out';
  }
  return 'uncounted';
}

export function getStatusLabel(status: StockStatus): string {
  switch (status) {
    case 'in_stock':
      return 'In Stock';
    case 'low':
      return 'Low Stock';
    case 'out':
      return 'Out of Stock';
    case 'uncounted':
      return 'Uncounted';
  }
}

export interface FilterSortOptions {
  departmentFilter?: string; // 'ALL' or exact department name
  brandFilter: string; // 'ALL' or exact brand name
  statusFilter: StatusFilter;
  searchQuery: string;
  sortField: SortField;
  sortDirection: SortDirection;
}

function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function splitAlphaDigit(token: string): string[] {
  const parts = token.match(/[a-z]+|\d+/g);
  return parts && parts.length > 1 ? parts : [token];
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

export function matchesInventorySearch(
  item: Pick<InventoryItem, 'fullName' | 'flavor' | 'brand' | 'department' | 'notes'>,
  rawQuery: string
): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return true;

  const normQuery = normalizeSearchText(trimmed);
  if (!normQuery) return true;

  const rawHaystack = `${item.fullName} ${item.flavor} ${item.brand} ${item.department} ${item.notes ?? ''}`;
  const normHaystack = normalizeSearchText(rawHaystack);
  const compactHaystack = normHaystack.replace(/\s+/g, '');
  const compactQuery = normQuery.replace(/\s+/g, '');

  if (normHaystack.includes(normQuery) || (compactQuery.length >= 2 && compactHaystack.includes(compactQuery))) {
    return true;
  }

  const tokens = normQuery.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (normHaystack.includes(token) || compactHaystack.includes(token)) {
      continue;
    }

    const stem = singularizeToken(token);
    if (stem !== token && (normHaystack.includes(stem) || compactHaystack.includes(stem))) {
      continue;
    }

    const subParts = splitAlphaDigit(token);
    if (
      subParts.length > 1 &&
      subParts.every((part) => {
        const partStem = singularizeToken(part);
        return (
          normHaystack.includes(part) ||
          compactHaystack.includes(part) ||
          (partStem !== part && normHaystack.includes(partStem))
        );
      })
    ) {
      continue;
    }

    return false;
  }

  return true;
}

export function filterAndSortItems(items: InventoryItem[], options: FilterSortOptions): InventoryItem[] {
  const query = options.searchQuery.trim();
  const deptFilter = options.departmentFilter ?? 'ALL';

  const filtered = items.filter((item) => {
    if (deptFilter !== 'ALL' && item.department !== deptFilter) {
      return false;
    }

    if (options.brandFilter !== 'ALL' && item.brand !== options.brandFilter) {
      return false;
    }

    if (options.statusFilter === 'need_order' && item.orderQty <= 0) {
      return false;
    }
    if (options.statusFilter === 'low_or_out') {
      const status = getStockStatus(item);
      if (status !== 'low' && status !== 'out') return false;
    }
    if (options.statusFilter === 'in_stock') {
      const status = getStockStatus(item);
      if (status !== 'in_stock') return false;
    }

    if (query && !matchesInventorySearch(item, query)) {
      return false;
    }

    return true;
  });

  const dir = options.sortDirection === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    switch (options.sortField) {
      case 'name':
        return a.flavor.localeCompare(b.flavor) * dir || a.brand.localeCompare(b.brand);
      case 'brand':
        return a.brand.localeCompare(b.brand) * dir || a.flavor.localeCompare(b.flavor);
      case 'department':
        return a.department.localeCompare(b.department) * dir || a.brand.localeCompare(b.brand);
      case 'onHand':
        return (a.onHand - b.onHand) * dir || a.flavor.localeCompare(b.flavor);
      case 'parLevel':
        return (a.parLevel - b.parLevel) * dir || a.flavor.localeCompare(b.flavor);
      case 'orderQty':
        return (a.orderQty - b.orderQty) * dir || a.flavor.localeCompare(b.flavor);
      default:
        return 0;
    }
  });
}

export function getDepartmentSummaries(
  items: InventoryItem[],
  departmentOrder: string[]
): DepartmentSummary[] {
  const map = new Map<string, DepartmentSummary & { _brands: Set<string> }>();

  for (const dept of departmentOrder) {
    map.set(dept, {
      department: dept,
      skuCount: 0,
      brandCount: 0,
      totalOnHand: 0,
      lowOrOutCount: 0,
      orderLineCount: 0,
      totalOrderQty: 0,
      _brands: new Set<string>(),
    });
  }

  for (const item of items) {
    let summary = map.get(item.department);
    if (!summary) {
      summary = {
        department: item.department,
        skuCount: 0,
        brandCount: 0,
        totalOnHand: 0,
        lowOrOutCount: 0,
        orderLineCount: 0,
        totalOrderQty: 0,
        _brands: new Set<string>(),
      };
      map.set(item.department, summary);
    }

    summary.skuCount += 1;
    summary._brands.add(item.brand);
    summary.brandCount = summary._brands.size;
    summary.totalOnHand += item.onHand;
    const status = getStockStatus(item);
    if (status === 'low' || status === 'out') {
      summary.lowOrOutCount += 1;
    }
    if (item.orderQty > 0) {
      summary.orderLineCount += 1;
      summary.totalOrderQty += item.orderQty;
    }
  }

  return Array.from(map.values()).map(({ _brands: _, ...rest }) => rest);
}

export function getBrandSummaries(
  items: InventoryItem[],
  brandOrder: string[],
  departmentFilter = 'ALL',
  extraSubcategories: string[] = []
): BrandSummary[] {
  const scopedItems =
    departmentFilter === 'ALL' ? items : items.filter((i) => i.department === departmentFilter);

  const map = new Map<string, BrandSummary>();

  for (const brand of brandOrder) {
    const first = scopedItems.find((i) => i.brand === brand);
    if (first) {
      map.set(brand, {
        brand,
        department: departmentFilter === 'ALL' ? first.department : departmentFilter,
        skuCount: 0,
        totalOnHand: 0,
        lowOrOutCount: 0,
        orderLineCount: 0,
        totalOrderQty: 0,
      });
    }
  }

  for (const item of scopedItems) {
    let summary = map.get(item.brand);
    if (!summary) {
      summary = {
        brand: item.brand,
        department: item.department,
        skuCount: 0,
        totalOnHand: 0,
        lowOrOutCount: 0,
        orderLineCount: 0,
        totalOrderQty: 0,
      };
      map.set(item.brand, summary);
    }

    summary.skuCount += 1;
    summary.totalOnHand += item.onHand;
    const status = getStockStatus(item);
    if (status === 'low' || status === 'out') {
      summary.lowOrOutCount += 1;
    }
    if (item.orderQty > 0) {
      summary.orderLineCount += 1;
      summary.totalOrderQty += item.orderQty;
    }
  }

  if (departmentFilter !== 'ALL') {
    for (const sub of extraSubcategories) {
      const clean = sub.trim();
      if (clean && !map.has(clean)) {
        map.set(clean, {
          brand: clean,
          department: departmentFilter,
          skuCount: 0,
          totalOnHand: 0,
          lowOrOutCount: 0,
          orderLineCount: 0,
          totalOrderQty: 0,
        });
      }
    }
  }

  return Array.from(map.values());
}

/**
 * Formats all items with orderQty > 0 into a clean distributor-ready message,
 * grouped by Department (when multiple departments have orders) and Brand Line.
 */
export function buildDistributorOrderText(
  items: InventoryItem[],
  note?: string,
  departmentFilter = 'ALL'
): string {
  const orderItems = items.filter(
    (i) => i.orderQty > 0 && (departmentFilter === 'ALL' || i.department === departmentFilter)
  );
  if (orderItems.length === 0) {
    return 'No items currently marked to order.';
  }

  const byDept = new Map<string, Map<string, InventoryItem[]>>();
  for (const item of orderItems) {
    let brandMap = byDept.get(item.department);
    if (!brandMap) {
      brandMap = new Map<string, InventoryItem[]>();
      byDept.set(item.department, brandMap);
    }
    const list = brandMap.get(item.brand) ?? [];
    list.push(item);
    brandMap.set(item.brand, list);
  }

  const showDeptHeaders = byDept.size > 1 || departmentFilter !== 'ALL';
  const lines: string[] = [];
  lines.push(departmentFilter !== 'ALL' ? `ORDER LIST — ${departmentFilter}` : 'ORDER LIST');
  if (note && note.trim()) {
    lines.push(`Note: ${note.trim()}`);
  }
  lines.push('');

  let grandTotal = 0;
  for (const [dept, brandMap] of byDept.entries()) {
    if (showDeptHeaders && byDept.size > 1) {
      const deptUnits = Array.from(brandMap.values())
        .flat()
        .reduce((s, i) => s + i.orderQty, 0);
      lines.push(`[${dept} — ${deptUnits} units]`);
    }
    for (const [brand, brandItems] of brandMap.entries()) {
      const brandTotal = brandItems.reduce((sum, i) => sum + i.orderQty, 0);
      grandTotal += brandTotal;
      lines.push(`${brand} (${brandTotal})`);
      for (const item of brandItems) {
        lines.push(`- ${item.fullName} x${item.orderQty}`);
      }
      lines.push('');
    }
  }

  lines.push(`Total: ${orderItems.length} items / ${grandTotal} units`);
  return lines.join('\n').trim();
}

/**
 * Exports either the complete inventory sheet or only pending Need-to-Order rows.
 */
export function exportInventoryCsv(items: InventoryItem[], mode: 'full' | 'order_only'): string {
  if (mode === 'order_only') {
    const header = ['Category', 'Subcategory', 'Product', 'Need to Order', 'Notes'];
    const orderItems = items.filter((i) => i.orderQty > 0);
    const rows = orderItems.map((i) => [
      escapeCsvField(i.department),
      escapeCsvField(i.brand),
      escapeCsvField(i.fullName),
      escapeCsvField(i.orderQty),
      escapeCsvField(i.notes ?? ''),
    ]);
    return [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
  }

  const header = ['Category', 'Subcategory', 'Product', 'Flavor', 'Need to Order', 'Notes'];
  const rows = items.map((i) => [
    escapeCsvField(i.department),
    escapeCsvField(i.brand),
    escapeCsvField(i.fullName),
    escapeCsvField(i.flavor),
    escapeCsvField(i.orderQty),
    escapeCsvField(i.notes ?? ''),
  ]);
  return [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Receives pending items (all or within a single department) into On-Hand stock.
 */
export function receivePendingOrder(
  items: InventoryItem[],
  note: string,
  timestamp = new Date().toISOString(),
  departmentFilter = 'ALL'
): { updatedItems: InventoryItem[]; record: OrderRecord | null } {
  const pending = items.filter(
    (i) => i.orderQty > 0 && (departmentFilter === 'ALL' || i.department === departmentFilter)
  );
  if (pending.length === 0) {
    return { updatedItems: items, record: null };
  }

  const recordItems: OrderRecordItem[] = pending.map((i) => ({
    itemId: i.id,
    department: i.department,
    brand: i.brand,
    fullName: i.fullName,
    flavor: i.flavor,
    quantity: i.orderQty,
  }));

  const totalUnits = recordItems.reduce((sum, r) => sum + r.quantity, 0);
  const defaultNote =
    departmentFilter !== 'ALL' ? `${departmentFilter} order placed` : 'Store order placed';

  const record: OrderRecord = {
    id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    receivedAt: timestamp,
    note: note.trim() || defaultNote,
    totalLines: recordItems.length,
    totalUnits,
    items: recordItems,
  };

  const pendingIds = new Set(pending.map((p) => p.id));
  const updatedItems = items.map((item) => {
    if (!pendingIds.has(item.id)) return item;
    return {
      ...item,
      onHand: item.onHand + item.orderQty,
      orderQty: 0,
      updatedAt: timestamp,
    };
  });

  return { updatedItems, record };
}

/**
 * Auto-populates orderQty for items below their configured Par Level.
 */
export function autoFillOrderFromPar(
  items: InventoryItem[],
  brandFilter = 'ALL',
  timestamp = new Date().toISOString(),
  departmentFilter = 'ALL'
): { updatedItems: InventoryItem[]; updatedCount: number } {
  let updatedCount = 0;
  const updatedItems = items.map((item) => {
    if (departmentFilter !== 'ALL' && item.department !== departmentFilter) return item;
    if (brandFilter !== 'ALL' && item.brand !== brandFilter) return item;
    if (item.parLevel <= 0 || item.onHand >= item.parLevel) return item;
    const shortage = item.parLevel - item.onHand;
    if (shortage <= item.orderQty) return item;
    updatedCount++;
    return {
      ...item,
      orderQty: shortage,
      updatedAt: timestamp,
    };
  });

  return { updatedItems, updatedCount };
}

/**
 * Renames a department tab across both the ordered departments array and every item in that department.
 */
export function renameDepartmentInState(
  departments: string[],
  items: InventoryItem[],
  oldName: string,
  newName: string
): { departments: string[]; items: InventoryItem[] } {
  const trimmed = normalizeHeader(newName);
  if (!trimmed || trimmed === oldName) {
    return { departments, items };
  }

  const nextDepts: string[] = [];
  const seen = new Set<string>();
  for (const d of departments) {
    const mapped = d === oldName ? trimmed : d;
    if (!seen.has(mapped)) {
      seen.add(mapped);
      nextDepts.push(mapped);
    }
  }

  const nextItems = items.map((item) =>
    item.department === oldName ? { ...item, department: trimmed } : item
  );

  return { departments: nextDepts, items: nextItems };
}

export interface MergeImportResult {
  departments: string[];
  brands: string[];
  items: InventoryItem[];
  addedCount: number;
  duplicatesSkipped: number;
}

/**
 * Merges or replaces catalog data from imported Excel/CSV sheets while strictly preventing
 * duplicate categories, subcategories, and products (matching canonically across casing,
 * punctuation, spacing, and brand-prefixed vs stripped product names).
 */
export function mergeImportedCatalog(
  current: { departments: string[]; brands: string[]; items: InventoryItem[] },
  parsed: ParsedSheetResult,
  mode: 'replace_all' | 'replace_tab' | 'merge',
  targetDepartment?: string
): MergeImportResult {
  if (mode === 'replace_all') {
    const deptLabelByKey = new Map<string, string>();
    const nextDepts: string[] = [];
    for (const d of parsed.departments) {
      const k = canonicalKey(d);
      if (!deptLabelByKey.has(k)) {
        deptLabelByKey.set(k, d);
        nextDepts.push(d);
      }
    }

    const brandLabelByKey = new Map<string, string>();
    const nextBrands: string[] = [];
    for (const b of parsed.brands) {
      const k = canonicalKey(b);
      if (!brandLabelByKey.has(k)) {
        brandLabelByKey.set(k, b);
        nextBrands.push(b);
      }
    }

    const itemMap = new Map<string, InventoryItem>();
    let duplicatesSkipped = parsed.duplicatesMerged;

    for (const incoming of parsed.items) {
      const deptKey = canonicalKey(incoming.department);
      const dept = deptLabelByKey.get(deptKey) ?? incoming.department;
      if (!deptLabelByKey.has(deptKey)) {
        deptLabelByKey.set(deptKey, dept);
        nextDepts.push(dept);
      }

      const brandKey = canonicalKey(incoming.brand);
      const brand = brandLabelByKey.get(brandKey) ?? incoming.brand;
      if (!brandLabelByKey.has(brandKey)) {
        brandLabelByKey.set(brandKey, brand);
        nextBrands.push(brand);
      }

      const key = canonicalProductKey(dept, brand, incoming.fullName, incoming.flavor);
      const existing = itemMap.get(key);
      if (existing) {
        duplicatesSkipped++;
        existing.orderQty = Math.max(existing.orderQty, incoming.orderQty);
        if (incoming.notes && !existing.notes) existing.notes = incoming.notes;
      } else {
        itemMap.set(key, {
          ...incoming,
          department: dept,
          brand,
          flavor: extractFlavorName(incoming.fullName, brand),
        });
      }
    }

    const items = Array.from(itemMap.values());
    return {
      departments: nextDepts.length > 0 ? nextDepts : current.departments,
      brands: nextBrands,
      items,
      addedCount: items.length,
      duplicatesSkipped,
    };
  }

  if (mode === 'replace_tab' && targetDepartment) {
    const targetKey = canonicalKey(targetDepartment);
    const existingTargetLabel =
      current.departments.find((d) => canonicalKey(d) === targetKey) ?? targetDepartment;
    const nextDepts = current.departments.some((d) => canonicalKey(d) === targetKey)
      ? [...current.departments]
      : [...current.departments, existingTargetLabel];

    const brandLabelByKey = new Map<string, string>();
    const nextBrands: string[] = [];
    for (const b of current.brands) {
      const k = canonicalKey(b);
      if (!brandLabelByKey.has(k)) {
        brandLabelByKey.set(k, b);
        nextBrands.push(b);
      }
    }

    const otherItems = current.items.filter((i) => canonicalKey(i.department) !== targetKey);
    const tabMap = new Map<string, InventoryItem>();
    let duplicatesSkipped = parsed.duplicatesMerged;

    for (const incoming of parsed.items) {
      const brandKey = canonicalKey(incoming.brand);
      const brand = brandLabelByKey.get(brandKey) ?? incoming.brand;
      if (!brandLabelByKey.has(brandKey)) {
        brandLabelByKey.set(brandKey, brand);
        nextBrands.push(brand);
      }
      const key = canonicalProductKey(existingTargetLabel, brand, incoming.fullName, incoming.flavor);
      const existing = tabMap.get(key);
      if (existing) {
        duplicatesSkipped++;
        existing.orderQty = Math.max(existing.orderQty, incoming.orderQty);
        if (incoming.notes && !existing.notes) existing.notes = incoming.notes;
      } else {
        tabMap.set(key, {
          ...incoming,
          department: existingTargetLabel,
          brand,
          flavor: extractFlavorName(incoming.fullName, brand),
        });
      }
    }

    const incomingItems = Array.from(tabMap.values());
    return {
      departments: nextDepts,
      brands: nextBrands,
      items: [...otherItems, ...incomingItems],
      addedCount: incomingItems.length,
      duplicatesSkipped,
    };
  }

  // mode === 'merge': match categories & subcategories canonically, never duplicate products
  const deptLabelByKey = new Map<string, string>();
  const nextDepts: string[] = [];
  for (const d of current.departments) {
    const k = canonicalKey(d);
    if (!deptLabelByKey.has(k)) {
      deptLabelByKey.set(k, d);
      nextDepts.push(d);
    }
  }
  for (const d of parsed.departments) {
    const k = canonicalKey(d);
    if (!deptLabelByKey.has(k)) {
      deptLabelByKey.set(k, d);
      nextDepts.push(d);
    }
  }

  const brandLabelByKey = new Map<string, string>();
  const nextBrands: string[] = [];
  for (const b of current.brands) {
    const k = canonicalKey(b);
    if (!brandLabelByKey.has(k)) {
      brandLabelByKey.set(k, b);
      nextBrands.push(b);
    }
  }
  for (const b of parsed.brands) {
    const k = canonicalKey(b);
    if (!brandLabelByKey.has(k)) {
      brandLabelByKey.set(k, b);
      nextBrands.push(b);
    }
  }

  const itemMap = new Map<string, InventoryItem>();
  // Also index by department + canonical fullName so a product moving from General -> specific subcategory doesn't duplicate
  const fullNameIndex = new Map<string, string>();

  for (const item of current.items) {
    const dept = deptLabelByKey.get(canonicalKey(item.department)) ?? item.department;
    const brand = brandLabelByKey.get(canonicalKey(item.brand)) ?? item.brand;
    const pKey = canonicalProductKey(dept, brand, item.fullName, item.flavor);
    if (!itemMap.has(pKey)) {
      itemMap.set(pKey, { ...item, department: dept, brand });
      fullNameIndex.set(`${canonicalKey(dept)}::${canonicalKey(item.fullName)}`, pKey);
    }
  }

  let addedCount = 0;
  let duplicatesSkipped = parsed.duplicatesMerged;

  for (const incoming of parsed.items) {
    const deptKey = canonicalKey(incoming.department);
    const dept = deptLabelByKey.get(deptKey) ?? incoming.department;
    if (!deptLabelByKey.has(deptKey)) {
      deptLabelByKey.set(deptKey, dept);
      nextDepts.push(dept);
    }

    const brandKey = canonicalKey(incoming.brand);
    const brand = brandLabelByKey.get(brandKey) ?? incoming.brand;
    if (!brandLabelByKey.has(brandKey)) {
      brandLabelByKey.set(brandKey, brand);
      nextBrands.push(brand);
    }

    const pKey = canonicalProductKey(dept, brand, incoming.fullName, incoming.flavor);
    const fnKey = `${canonicalKey(dept)}::${canonicalKey(incoming.fullName)}`;
    const matchedKey = itemMap.has(pKey) ? pKey : fullNameIndex.get(fnKey);

    if (matchedKey && itemMap.has(matchedKey)) {
      const existing = itemMap.get(matchedKey)!;
      duplicatesSkipped++;
      const upgradedBrand =
        canonicalKey(existing.brand) === 'general' && canonicalKey(brand) !== 'general'
          ? brand
          : existing.brand;
      itemMap.set(matchedKey, {
        ...existing,
        brand: upgradedBrand,
        flavor: extractFlavorName(existing.fullName, upgradedBrand),
        orderQty: incoming.orderQty > 0 ? incoming.orderQty : existing.orderQty,
        notes: incoming.notes ?? existing.notes,
        updatedAt: incoming.updatedAt,
      });
    } else {
      const normalizedIncoming: InventoryItem = {
        ...incoming,
        department: dept,
        brand,
        flavor: extractFlavorName(incoming.fullName, brand),
      };
      itemMap.set(pKey, normalizedIncoming);
      fullNameIndex.set(fnKey, pKey);
      addedCount++;
    }
  }

  return {
    departments: nextDepts,
    brands: nextBrands,
    items: Array.from(itemMap.values()),
    addedCount,
    duplicatesSkipped,
  };
}

