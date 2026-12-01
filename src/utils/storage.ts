import { DEFAULT_DEPARTMENTS, NON_VAPE_DEPARTMENT_SEEDS } from '../data/departmentsSeed';
import { INITIAL_ORDER_LIST_CSV } from '../data/seedSheetCsv';
import type { InventoryItem, OrderRecord } from '../types/inventory';
import { canonicalProductKey, parseOrderListCsv } from './inventory';

const STORAGE_KEY_V2 = 'stocksheet_inventory_state_v2';
const STORAGE_KEY_V1 = 'stocksheet_inventory_state_v1';
const SODA_CANDIES_SYNC_KEY = 'stocksheet_soda_candies_sync_v1';
const CIGARETTES_SYNC_KEY = 'stocksheet_cigarettes_sync_v1';

const LEGACY_SODA_CANDIES_BRANDS = new Set([
  'Exotic & Classic Sodas',
  'Energy & Hydration',
  'Candies & Gummies',
  'Chips & Snacks',
]);

export interface PersistedInventoryState {
  departments: string[];
  items: InventoryItem[];
  brands: string[];
  customSubcategories: Record<string, string[]>;
  history: OrderRecord[];
}

export function createSeedState(): PersistedInventoryState {
  const now = new Date().toISOString();
  const vapesParsed = parseOrderListCsv(INITIAL_ORDER_LIST_CSV, now, 'VAPES');

  const allItems: InventoryItem[] = [...vapesParsed.items];
  const allBrands: string[] = [...vapesParsed.brands];
  const seenBrands = new Set<string>(vapesParsed.brands);

  for (const seed of NON_VAPE_DEPARTMENT_SEEDS) {
    const parsed = parseOrderListCsv(seed.csv, now, seed.department);
    allItems.push(...parsed.items);
    for (const b of parsed.brands) {
      if (!seenBrands.has(b)) {
        seenBrands.add(b);
        allBrands.push(b);
      }
    }
  }

  return {
    departments: [...DEFAULT_DEPARTMENTS],
    items: allItems,
    brands: allBrands,
    customSubcategories: {},
    history: [],
  };
}

function syncSodaCandiesCatalogIfNeeded(
  state: PersistedInventoryState
): PersistedInventoryState {
  try {
    if (window.localStorage.getItem(SODA_CANDIES_SYNC_KEY) === 'done') {
      return state;
    }
  } catch {
    return state;
  }

  const sodaSeed = NON_VAPE_DEPARTMENT_SEEDS.find((s) => s.department === 'SODA & CANDIES');
  if (!sodaSeed) return state;

  const now = new Date().toISOString();
  const parsedSoda = parseOrderListCsv(sodaSeed.csv, now, 'SODA & CANDIES');

  // Keep all non-"SODA & CANDIES" items untouched, plus any custom or actively ordered SODA & CANDIES items
  const keptItems = state.items.filter(
    (item) =>
      item.department !== 'SODA & CANDIES' ||
      item.orderQty > 0 ||
      !LEGACY_SODA_CANDIES_BRANDS.has(item.brand)
  );

  const existingKeys = new Set(
    keptItems.map((i) => canonicalProductKey(i.department, i.brand, i.fullName, i.flavor))
  );

  const additions: InventoryItem[] = [];
  for (const item of parsedSoda.items) {
    const key = canonicalProductKey(item.department, item.brand, item.fullName, item.flavor);
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      additions.push(item);
    }
  }

  const nextDepartments = state.departments.includes('SODA & CANDIES')
    ? state.departments
    : [...state.departments, 'SODA & CANDIES'];

  const nextBrands = Array.from(
    new Set([
      ...state.brands.filter((b) => !LEGACY_SODA_CANDIES_BRANDS.has(b)),
      ...parsedSoda.brands,
    ])
  );

  const updated: PersistedInventoryState = {
    ...state,
    departments: nextDepartments,
    items: [...keptItems, ...additions],
    brands: nextBrands,
  };

  try {
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(updated));
    window.localStorage.setItem(SODA_CANDIES_SYNC_KEY, 'done');
  } catch {
    // Ignore storage quota errors gracefully
  }

  return updated;
}

function syncCigarettesCatalogIfNeeded(
  state: PersistedInventoryState
): PersistedInventoryState {
  try {
    if (window.localStorage.getItem(CIGARETTES_SYNC_KEY) === 'done') {
      return state;
    }
  } catch {
    return state;
  }

  const cigSeed = NON_VAPE_DEPARTMENT_SEEDS.find((s) => s.department === 'CIGARETTES');
  if (!cigSeed) return state;

  const now = new Date().toISOString();
  const parsedCigs = parseOrderListCsv(cigSeed.csv, now, 'CIGARETTES');

  const existingKeys = new Set(
    state.items.map((i) => canonicalProductKey(i.department, i.brand, i.fullName, i.flavor))
  );

  const additions: InventoryItem[] = [];
  for (const item of parsedCigs.items) {
    const key = canonicalProductKey(item.department, item.brand, item.fullName, item.flavor);
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      additions.push(item);
    }
  }

  let nextDepartments = state.departments;
  if (!state.departments.includes('CIGARETTES')) {
    const wrapsIdx = state.departments.indexOf('WRAPS, BLUNTS & PAPERS');
    if (wrapsIdx >= 0) {
      nextDepartments = [
        ...state.departments.slice(0, wrapsIdx + 1),
        'CIGARETTES',
        ...state.departments.slice(wrapsIdx + 1),
      ];
    } else {
      nextDepartments = [...state.departments, 'CIGARETTES'];
    }
  }

  const nextBrands = Array.from(new Set([...state.brands, ...parsedCigs.brands]));

  const updated: PersistedInventoryState = {
    ...state,
    departments: nextDepartments,
    items: [...state.items, ...additions],
    brands: nextBrands,
  };

  try {
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(updated));
    window.localStorage.setItem(CIGARETTES_SYNC_KEY, 'done');
  } catch {
    // Ignore storage quota errors gracefully
  }

  return updated;
}

export function loadInventoryState(): PersistedInventoryState {
  try {
    const rawV2 = window.localStorage.getItem(STORAGE_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<PersistedInventoryState>;
      if (Array.isArray(parsed.items) && Array.isArray(parsed.departments) && parsed.departments.length > 0) {
        const loaded: PersistedInventoryState = {
          departments: parsed.departments,
          items: parsed.items.map((item) => ({
            ...item,
            department: item.department || 'VAPES',
          })),
          brands: Array.isArray(parsed.brands) ? parsed.brands : [],
          customSubcategories:
            parsed.customSubcategories && typeof parsed.customSubcategories === 'object'
              ? parsed.customSubcategories
              : {},
          history: Array.isArray(parsed.history) ? parsed.history : [],
        };
        return syncCigarettesCatalogIfNeeded(syncSodaCandiesCatalogIfNeeded(loaded));
      }
    }

    // Seamlessly upgrade v1 vape-only local edits by keeping v1 VAPES items + adding the 7 other department tabs
    const rawV1 = window.localStorage.getItem(STORAGE_KEY_V1);
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1) as {
        items?: Array<Omit<InventoryItem, 'department'> & { department?: string }>;
        brands?: string[];
        history?: OrderRecord[];
      };
      if (Array.isArray(parsedV1.items) && parsedV1.items.length > 0) {
        const seed = createSeedState();
        const nonVapeItems = seed.items.filter((i) => i.department !== 'VAPES');
        const v1Items: InventoryItem[] = parsedV1.items.map((i) => ({
          ...i,
          department: i.department || 'VAPES',
        }));
        const mergedBrands = Array.from(new Set([...(parsedV1.brands ?? []), ...seed.brands]));
        try {
          window.localStorage.setItem(SODA_CANDIES_SYNC_KEY, 'done');
          window.localStorage.setItem(CIGARETTES_SYNC_KEY, 'done');
        } catch {
          // Ignore storage quota errors
        }
        return {
          departments: seed.departments,
          items: [...v1Items, ...nonVapeItems],
          brands: mergedBrands,
          customSubcategories: {},
          history: Array.isArray(parsedV1.history)
            ? parsedV1.history.map((rec) => ({
                ...rec,
                items: rec.items.map((it) => ({ ...it, department: it.department || 'VAPES' })),
              }))
            : [],
        };
      }
    }

    const fresh = createSeedState();
    try {
      window.localStorage.setItem(SODA_CANDIES_SYNC_KEY, 'done');
      window.localStorage.setItem(CIGARETTES_SYNC_KEY, 'done');
    } catch {
      // Ignore storage quota errors
    }
    return fresh;
  } catch {
    return createSeedState();
  }
}

export function saveInventoryState(state: PersistedInventoryState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function triggerCsvDownload(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
