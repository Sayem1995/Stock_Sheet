import type { InventoryItem } from '../types/inventory';

export interface SubcategorySectionSpec {
  id: string;
  label: string;
}

export interface GroupedSubcategorySection<T> {
  id: string;
  label: string;
  entries: T[];
}

const SODA_KEYWORDS = [
  'soda',
  'can soda',
  'bottle soda',
  'drink',
  'drinks',
  'beverage',
  'everfresh',
  'calypso',
  'clearfruit',
  'snapple',
  'gatorade',
  'energy',
  'redbull',
  'red bull',
  'monster',
  'celsius',
  'rockstar',
  'reign',
  'bang',
  'alani',
  'ghost energy',
  'c4',
  'prime',
  'arizona',
  'coke',
  'coca-cola',
  'coca cola',
  'pepsi',
  'sprite',
  'fanta',
  'sunkist',
  'dr pepper',
  'dr. pepper',
  'mountain dew',
  'mtn dew',
  'canada dry',
  'schweppes',
  'schwepps',
  'a&w',
  'root beer',
  'ginger ale',
  'brisk',
  'hawaiian punch',
  'hawain punch',
  'jarritos',
  'faygo',
  'crush',
  'minute maid',
  'tropicana',
  'powerade',
  'bodyarmor',
  'body armor',
  'vitaminwater',
  'liquid death',
  'essentia',
  'fiji',
  'smartwater',
  'dasani',
  'aquafina',
  'poland spring',
  'water',
  'juice',
  'lemonade',
  'limeade',
  'iced tea',
  'tea',
  'punch',
  'cola',
  'seltzer',
  'sparkling',
  'coffee',
  'starbucks',
  'yoo-hoo',
  'yoohoo',
  'nesquik',
  'mistic',
  'jumex',
  'goya',
  'ramune',
  'ocean spray',
  'v8',
  '7up',
  '7-up',
  'sierra mist',
  'starry',
  'mug',
  'barq',
  'mello yello',
  'squirt',
  'sun drop',
  'rc cola',
];

const CANDY_KEYWORDS = [
  'candy',
  'candies',
  'chocolate',
  'gum',
  'gums',
  'gummy',
  'gummies',
  'sour',
  'mint',
  'mints',
  'lollipop',
  'snack',
  'snacks',
  'chips',
  'cookie',
  'cookies',
  'reese',
  'snickers',
  'm&m',
  'kit kat',
  'kitkat',
  'twix',
  'hershey',
  'butterfinger',
  'milky way',
  'musketeers',
  'baby ruth',
  'york',
  'charleston',
  'almond joy',
  'mounds',
  'skittles',
  'starburst',
  'sour patch',
  'jolly rancher',
  'airheads',
  'nerds',
  'mike and ike',
  'mike & ike',
  'swedish fish',
  'twizzlers',
  'haribo',
  'trolli',
  'blow pop',
  'life savers',
  'lifesavers',
  'welch',
  'fruit snack',
  'extra ',
  'trident',
  'orbit',
  'wrigley',
  'doublemint',
  'juicy fruit',
  'big red',
  'ice breakers',
  'mentos',
  'tic tac',
  'altoids',
  'hubba bubba',
  'bubble yum',
  'hi-chew',
  'hichew',
  'hi chew',
  'ring pop',
  'push pop',
  'dum dums',
  'tootsie',
  'smarties',
  'sweetarts',
  'spree',
  'laffy taffy',
  'now and later',
  'payday',
  '100 grand',
  'crunch',
  'warheads',
  'albanese',
  'ferrero',
  'kinder',
  'oreo',
  'takis',
  'doritos',
  'cheetos',
  'pringles',
  'slim jim',
  'jerky',
  'peanut butter cup',
  'pez',
  'gobstopper',
];

const BLUNT_KEYWORDS = [
  'blunt',
  'blunts',
  'backwood',
  'swisher',
  'dutch master',
  'dutch ',
  'game ',
  'game leaf',
  'game cigar',
  'white owl',
  'optimo',
  'phillies',
  'garcia',
  'entourage',
  'good times',
  'bluntville',
  'al capone',
  'slapwood',
  'brothers broadleaf',
  'cigarillo',
  'cigar',
  '4k',
  'show ',
  'jackpot',
  'pom pom',
  'zig-zag cigar',
  'zig zag cigar',
  'havana',
  'black & mild',
  'black and mild',
];

const WRAP_KEYWORDS = [
  'wrap',
  'wraps',
  'grabba',
  'fronto',
  'leaf',
  'leaves',
  'looseleaf',
  'loose leaf',
  'camo',
  'high hemp',
  'hemp wrap',
  'king palm',
  'billionaire',
  'twisted hemp',
  'juicy',
  'cyclone',
  'royal blunt',
  'million banana',
  'true hemp',
  'kush hemp',
  'mike tyson',
  'tyson',
  'futura',
  'funnels',
  'funnel',
];

const PAPER_KEYWORDS = [
  'rolling paper',
  'paper',
  'papers',
  'cone',
  'cones',
  'raw',
  'ocb',
  'zig-zag',
  'zig zag',
  'zigzag',
  'elements',
  'vibes',
  'blazy susan',
  'bambu',
  'job ',
  'rizla',
  'bob marley',
  'top ',
  'bugler',
  'filter',
  'tips',
  'pre-rolled',
  'preroll',
];

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[’‘`]/g, "'").trim();
}

function matchesAny(haystack: string, keywords: string[]): boolean {
  for (const kw of keywords) {
    if (haystack.includes(kw)) return true;
  }
  return false;
}

function isSodaAndCandiesDepartment(department: string): boolean {
  const norm = normalizeText(department);
  return norm.includes('soda') && norm.includes('cand');
}

function isWrapsAndBluntsDepartment(department: string): boolean {
  const norm = normalizeText(department);
  return (
    (norm.includes('wrap') && (norm.includes('blunt') || norm.includes('paper'))) ||
    (norm.includes('blunt') && norm.includes('paper'))
  );
}

export function getDepartmentSectionSpecs(department: string): SubcategorySectionSpec[] | null {
  if (isSodaAndCandiesDepartment(department)) {
    return [
      { id: 'soda', label: 'Soda' },
      { id: 'candies', label: 'Candies' },
    ];
  }
  if (isWrapsAndBluntsDepartment(department)) {
    return [
      { id: 'wraps', label: 'Wraps' },
      { id: 'blunts', label: 'Blunts' },
      { id: 'papers', label: 'Papers' },
    ];
  }
  return null;
}

export function classifySubcategorySection(
  department: string,
  subcategoryName: string,
  sampleItems?: InventoryItem[]
): string | null {
  const normBrand = normalizeText(subcategoryName);
  const sampleText =
    sampleItems && sampleItems.length > 0
      ? normalizeText(
          sampleItems
            .slice(0, 6)
            .map((i) => `${i.fullName} ${i.flavor}`)
            .join(' ')
        )
      : '';

  if (isSodaAndCandiesDepartment(department)) {
    // Check explicit candy matches on the subcategory title first
    if (matchesAny(normBrand, CANDY_KEYWORDS)) return 'candies';
    if (matchesAny(normBrand, SODA_KEYWORDS)) return 'soda';

    // Fall back to checking product names inside the subcategory
    if (sampleText) {
      if (matchesAny(sampleText, CANDY_KEYWORDS) && !matchesAny(sampleText, SODA_KEYWORDS)) {
        return 'candies';
      }
      if (matchesAny(sampleText, SODA_KEYWORDS)) {
        return 'soda';
      }
      if (matchesAny(sampleText, CANDY_KEYWORDS)) {
        return 'candies';
      }
    }
    return 'soda';
  }

  if (isWrapsAndBluntsDepartment(department)) {
    // Check explicit subcategory name matches first:
    // "Hemp Wraps & Papers" -> Wraps; "RAW Rolling Papers" -> Papers; "Backwoods" / "Swisher" -> Blunts
    if (normBrand === 'game' || matchesAny(normBrand, BLUNT_KEYWORDS)) return 'blunts';
    if (matchesAny(normBrand, WRAP_KEYWORDS)) return 'wraps';
    if (matchesAny(normBrand, PAPER_KEYWORDS)) return 'papers';

    if (sampleText) {
      if (matchesAny(sampleText, BLUNT_KEYWORDS)) return 'blunts';
      if (matchesAny(sampleText, WRAP_KEYWORDS)) return 'wraps';
      if (matchesAny(sampleText, PAPER_KEYWORDS)) return 'papers';
    }
    return 'wraps';
  }

  return null;
}

/**
 * Groups subcategories into named sections for departments that support section separation
 * (such as SODA & CANDIES -> Soda / Candies, and WRAPS, BLUNTS & PAPERS -> Wraps / Blunts / Papers).
 * Returns null for departments that do not split into sections.
 */
export function groupSubcategoriesBySection<T>(
  department: string,
  entries: T[],
  getBrand: (entry: T) => string,
  getItems?: (entry: T) => InventoryItem[] | undefined
): GroupedSubcategorySection<T>[] | null {
  const specs = getDepartmentSectionSpecs(department);
  if (!specs) return null;

  const buckets = new Map<string, GroupedSubcategorySection<T>>();
  for (const spec of specs) {
    buckets.set(spec.id, { id: spec.id, label: spec.label, entries: [] });
  }

  for (const entry of entries) {
    const sectionId =
      classifySubcategorySection(department, getBrand(entry), getItems?.(entry)) ?? specs[0].id;
    const bucket = buckets.get(sectionId) ?? buckets.get(specs[0].id)!;
    bucket.entries.push(entry);
  }

  return specs
    .map((spec) => buckets.get(spec.id)!)
    .filter((section) => section.entries.length > 0);
}
