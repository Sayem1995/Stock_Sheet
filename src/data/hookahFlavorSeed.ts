export const HOOKAH_FLAVOR_DEFAULT_DEPARTMENT = 'HOOKAH FLAVOR';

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

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildHookahDepartmentCsv(): string {
  const lines: string[] = ['BRANDS,,,'];
  HOOKAH_SUBCATEGORY_CATALOG.forEach((subcat, idx) => {
    if (idx > 0) {
      lines.push(',,,');
    }
    lines.push(`${escapeCsvCell(subcat.name)},,,`);
    for (const flavor of subcat.flavors) {
      lines.push(`${escapeCsvCell(`${subcat.name} — ${flavor}`)},,,`);
    }
  });
  return lines.join('\n');
}

/**
 * Resolves the user's existing Hookah Flavor category tab name (preserving exact casing)
 * so new subcategories & flavors land directly inside their existing Hookah Flavor section.
 */
export function resolveHookahDepartmentName(
  departments: string[],
  customSubcategories: Record<string, string[]> = {}
): string {
  const candidates = Array.from(
    new Set([...departments, ...Object.keys(customSubcategories)])
  ).filter((d) => d.trim().length > 0);

  const exactFlavorTab = candidates.find((d) => {
    const lower = d.toLowerCase();
    return lower.includes('hookah') && lower.includes('flavor');
  });
  if (exactFlavorTab) return exactFlavorTab;

  const hookahTab = candidates.find((d) => {
    const lower = d.toLowerCase();
    return lower.includes('hookah') || lower.includes('shisha');
  });
  if (hookahTab) return hookahTab;

  return HOOKAH_FLAVOR_DEFAULT_DEPARTMENT;
}
