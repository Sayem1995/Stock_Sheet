import type { InventoryItem } from '../types/inventory';

export const HOOKAH_FLAVOR_DEFAULT_DEPARTMENT = 'SMOKING ACCESSORIES';
export const HOOKAH_FLAVOR_DEFAULT_SUBCATEGORY = 'Hookah Flavor';
export const LEGACY_HOOKAH_SEPARATE_DEPARTMENT = 'HOOKAH FLAVOR';

export const AL_FAKHER_FLAVORS: readonly string[] = [
  'Two Apples',
  'Two Apples Bahraini',
  'Mint',
  'Spearmint',
  'Blueberry',
  'Blueberry with Mint',
  'Grape',
  'Grape with Mint',
  'Watermelon',
  'Watermelon with Mint',
  'Peach',
  'Mango',
  'Strawberry',
  'Strawberry with Cream',
  'Orange',
  'Orange with Mint',
  'Orange with Cream',
  'Lemon',
  'Lemon with Mint',
  'Citrus with Mint',
  'Grapefruit',
  'Grapefruit with Mint',
  'Cherry',
  'Cherry with Mint',
  'Berry',
  'Grape with Berry',
  'Guava',
  'Kiwi',
  'Pineapple',
  'Banana',
  'Apricot',
  'Plum',
  'Melon',
  'Coconut',
  'Vanilla',
  'Rose',
  'Grenadine',
  'Gum',
  'Gum with Mint',
  'Gum with Cinnamon',
  'Hubbly',
  'Mojito',
  'Mint with Cream',
  'Cocktail',
  'Cappuccino',
  'Cinnamon',
  'Fresh...!',
  'California Citrus Breeze',
  'Magic Love',
  'Dream Scape',
  'Harvest Moon',
  'Diamond Dust',
  'Florida Orange Creamsicle',
  'Georgia Peach Pie',
] as const;

export const ADALYA_FLAVORS: readonly string[] = [
  'Angel Lips',
  'Bagdadi',
  'Baku Nights',
  'Berlin Nights',
  'Blue Dragon',
  'Blue MLN',
  'Blueberry Mint',
  'Double Melon Ice',
  'Egyptian Double Apple',
  'English Lord',
  'Grape',
  'Grape Mint',
  'Gum',
  'Gum Mint',
  'Gum Mastik',
  'Chewing Gum Cinnamon',
  'Chewing Gum Mint',
  'Havana',
  'Hawaii',
  'Ice',
  'Ice Lime on the Rocks',
  'Jamaican Vibes',
  'JK 777',
  'Lady Killer',
  'Lemon Mint',
  'Love 66',
  'Madagascar Nights',
  'Mango',
  'Mango Mint',
  'Mi Amor',
  'Mint',
  'Orange',
  'Orange Mint',
  'Peach',
  'Peach Mint',
  'Punkman',
  'Sheikh Money',
  'Skyfall',
  'Strawberry Splash',
  'Swiss Bonbon',
  'The Two Apples',
  'Watermelon',
  'Watermelon Mint',
] as const;

export interface HookahSubcategorySeed {
  name: string;
  flavors: readonly string[];
}

export const HOOKAH_SUBCATEGORY_CATALOG: readonly HookahSubcategorySeed[] = [
  { name: 'Al Fakher 50G', flavors: AL_FAKHER_FLAVORS },
  { name: 'Al Fakher 250G', flavors: AL_FAKHER_FLAVORS },
  { name: 'Adalya 50G', flavors: ADALYA_FLAVORS },
  { name: 'Adalya 250G', flavors: ADALYA_FLAVORS },
] as const;

export const HOOKAH_SUBCATEGORY_NAMES: readonly string[] = HOOKAH_SUBCATEGORY_CATALOG.map(
  (entry) => entry.name
);

const HOOKAH_SUBGROUP_INDEX = new Map<string, number>(
  HOOKAH_SUBCATEGORY_NAMES.map((name, idx) => [name.toLowerCase(), idx])
);

const AL_FAKHER_ORDER_MAP = new Map<string, number>(
  AL_FAKHER_FLAVORS.map((flavor, idx) => [flavor.toLowerCase(), idx])
);

const ADALYA_ORDER_MAP = new Map<string, number>(
  ADALYA_FLAVORS.map((flavor, idx) => [flavor.toLowerCase(), idx])
);

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Builds the Hookah Flavor subcategory CSV block embedded inside SMOKING ACCESSORIES.
 */
export function buildHookahSubcategoryCsvBlock(): string {
  const lines: string[] = [`${HOOKAH_FLAVOR_DEFAULT_SUBCATEGORY},,,`];
  for (const subcat of HOOKAH_SUBCATEGORY_CATALOG) {
    for (const flavor of subcat.flavors) {
      lines.push(`${escapeCsvCell(`${subcat.name} - ${flavor}`)},,,`);
    }
  }
  return lines.join('\n');
}

/**
 * Detects which of the 4 Hookah Flavor sub-categories (Al Fakher 50G, Al Fakher 250G,
 * Adalya 50G, Adalya 250G) an item belongs to.
 */
export function getHookahSubgroupForItem(item: {
  fullName: string;
  flavor: string;
  notes?: string;
}): string | null {
  const noteTrimmed = (item.notes ?? '').trim();
  if (noteTrimmed) {
    const noteMatch = HOOKAH_SUBCATEGORY_NAMES.find(
      (name) => name.toLowerCase() === noteTrimmed.toLowerCase()
    );
    if (noteMatch) return noteMatch;
  }

  for (const candidate of [item.fullName, item.flavor]) {
    const lower = candidate.trim().toLowerCase();
    for (const name of HOOKAH_SUBCATEGORY_NAMES) {
      const prefix = name.toLowerCase();
      if (
        lower.startsWith(`${prefix} —`) ||
        lower.startsWith(`${prefix} -`) ||
        lower.startsWith(`${prefix} –`) ||
        lower.startsWith(`${prefix} `)
      ) {
        return name;
      }
    }
  }

  return null;
}

/**
 * Strips the leading Hookah sub-category prefix (e.g. "Al Fakher 50G — Two Apples" -> "Two Apples")
 * for clean card titles when browsing inside that sub-category tab.
 */
export function stripHookahSubgroupPrefix(label: string, subgroup: string): string {
  const trimmed = label.trim();
  const lower = trimmed.toLowerCase();
  const prefix = subgroup.toLowerCase();
  if (lower.startsWith(prefix)) {
    const rest = trimmed.slice(subgroup.length).replace(/^[\s—–-]+/, '').trim();
    if (rest) return rest;
  }
  return trimmed;
}

/**
 * Compares two Hookah Flavor items so they sort by sub-category
 * (Al Fakher 50G -> Al Fakher 250G -> Adalya 50G -> Adalya 250G)
 * and by exact catalog checklist order within each sub-category.
 */
export function compareHookahFlavorItems(
  a: { fullName: string; flavor: string; notes?: string },
  b: { fullName: string; flavor: string; notes?: string }
): number {
  const aGroup = getHookahSubgroupForItem(a);
  const bGroup = getHookahSubgroupForItem(b);
  const aGroupIdx = aGroup ? (HOOKAH_SUBGROUP_INDEX.get(aGroup.toLowerCase()) ?? 999) : 999;
  const bGroupIdx = bGroup ? (HOOKAH_SUBGROUP_INDEX.get(bGroup.toLowerCase()) ?? 999) : 999;
  if (aGroupIdx !== bGroupIdx) return aGroupIdx - bGroupIdx;

  if (aGroup) {
    const aClean = stripHookahSubgroupPrefix(a.flavor || a.fullName, aGroup).toLowerCase();
    const bClean = stripHookahSubgroupPrefix(b.flavor || b.fullName, aGroup).toLowerCase();
    const map = aGroup.toLowerCase().startsWith('al fakher')
      ? AL_FAKHER_ORDER_MAP
      : ADALYA_ORDER_MAP;
    const aIdx = map.get(aClean);
    const bIdx = map.get(bClean);
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
  }

  return (a.flavor || a.fullName).localeCompare(b.flavor || b.fullName, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Resolves the user's existing "Hookah Flavor" subcategory and parent department
 * (e.g. SMOKING ACCESSORIES -> Hookah Flavor), preserving exact store casing.
 */
export function resolveHookahFlavorTarget(
  departments: string[],
  customSubcategories: Record<string, string[]>,
  items: InventoryItem[]
): { department: string; subcategory: string } {
  // 1. Check custom subcategories first (matches user's manually created "Hookah Flavor" under SMOKING ACCESSORIES)
  for (const [dept, subcats] of Object.entries(customSubcategories)) {
    const match = subcats.find((s) => s.trim().toLowerCase().includes('hookah flavor'));
    if (match) {
      return { department: dept, subcategory: match };
    }
  }

  // 2. Check existing items for a matching subcategory brand
  const itemMatch = items.find((item) => item.brand.trim().toLowerCase().includes('hookah flavor'));
  if (itemMatch) {
    return { department: itemMatch.department, subcategory: itemMatch.brand };
  }

  // 3. Default to SMOKING ACCESSORIES (exact casing if present) -> Hookah Flavor
  const smokingDept =
    departments.find((d) => d.trim().toLowerCase() === HOOKAH_FLAVOR_DEFAULT_DEPARTMENT.toLowerCase()) ??
    HOOKAH_FLAVOR_DEFAULT_DEPARTMENT;

  return {
    department: smokingDept,
    subcategory: HOOKAH_FLAVOR_DEFAULT_SUBCATEGORY,
  };
}
