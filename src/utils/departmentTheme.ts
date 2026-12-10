export interface DepartmentTheme {
  id: string;
  /** Solid active button (active dropdown item, primary CTA) */
  solidBg: string;
  solidHover: string;
  solidText: string;
  /** Soft translucent liquid-glass button / dropdown highlight */
  softBg: string;
  softHover: string;
  softText: string;
  softBorder: string;
  /** Stronger liquid-glass tint when an item is queued to order */
  activeCardBg: string;
  activeCardBorder: string;
  /** Accent text & small swatch color for color coding */
  accentText: string;
  swatchBg: string;
  /** Subtle focus ring */
  focusRing: string;
}

const PALETTES: Record<string, DepartmentTheme> = {
  indigo: {
    id: 'indigo',
    solidBg: 'bg-indigo-600/95',
    solidHover: 'hover:bg-indigo-700',
    solidText: 'text-white',
    softBg: 'bg-indigo-50/75',
    softHover: 'hover:bg-indigo-100/80',
    softText: 'text-indigo-950',
    softBorder: 'border-indigo-200/80',
    activeCardBg: 'bg-indigo-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-indigo-400/80',
    accentText: 'text-indigo-700',
    swatchBg: 'bg-indigo-500',
    focusRing: 'focus-visible:ring-indigo-500',
  },
  amber: {
    id: 'amber',
    solidBg: 'bg-amber-600/95',
    solidHover: 'hover:bg-amber-700',
    solidText: 'text-white',
    softBg: 'bg-amber-50/75',
    softHover: 'hover:bg-amber-100/80',
    softText: 'text-amber-950',
    softBorder: 'border-amber-200/80',
    activeCardBg: 'bg-amber-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-amber-400/80',
    accentText: 'text-amber-800',
    swatchBg: 'bg-amber-500',
    focusRing: 'focus-visible:ring-amber-500',
  },
  emerald: {
    id: 'emerald',
    solidBg: 'bg-emerald-600/95',
    solidHover: 'hover:bg-emerald-700',
    solidText: 'text-white',
    softBg: 'bg-emerald-50/75',
    softHover: 'hover:bg-emerald-100/80',
    softText: 'text-emerald-950',
    softBorder: 'border-emerald-200/80',
    activeCardBg: 'bg-emerald-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-emerald-400/80',
    accentText: 'text-emerald-700',
    swatchBg: 'bg-emerald-500',
    focusRing: 'focus-visible:ring-emerald-500',
  },
  rose: {
    id: 'rose',
    solidBg: 'bg-rose-600/95',
    solidHover: 'hover:bg-rose-700',
    solidText: 'text-white',
    softBg: 'bg-rose-50/75',
    softHover: 'hover:bg-rose-100/80',
    softText: 'text-rose-950',
    softBorder: 'border-rose-200/80',
    activeCardBg: 'bg-rose-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-rose-400/80',
    accentText: 'text-rose-700',
    swatchBg: 'bg-rose-500',
    focusRing: 'focus-visible:ring-rose-500',
  },
  sky: {
    id: 'sky',
    solidBg: 'bg-sky-600/95',
    solidHover: 'hover:bg-sky-700',
    solidText: 'text-white',
    softBg: 'bg-sky-50/75',
    softHover: 'hover:bg-sky-100/80',
    softText: 'text-sky-950',
    softBorder: 'border-sky-200/80',
    activeCardBg: 'bg-sky-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-sky-400/80',
    accentText: 'text-sky-700',
    swatchBg: 'bg-sky-500',
    focusRing: 'focus-visible:ring-sky-500',
  },
  teal: {
    id: 'teal',
    solidBg: 'bg-teal-600/95',
    solidHover: 'hover:bg-teal-700',
    solidText: 'text-white',
    softBg: 'bg-teal-50/75',
    softHover: 'hover:bg-teal-100/80',
    softText: 'text-teal-950',
    softBorder: 'border-teal-200/80',
    activeCardBg: 'bg-teal-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-teal-400/80',
    accentText: 'text-teal-700',
    swatchBg: 'bg-teal-500',
    focusRing: 'focus-visible:ring-teal-500',
  },
  fuchsia: {
    id: 'fuchsia',
    solidBg: 'bg-fuchsia-600/95',
    solidHover: 'hover:bg-fuchsia-700',
    solidText: 'text-white',
    softBg: 'bg-fuchsia-50/75',
    softHover: 'hover:bg-fuchsia-100/80',
    softText: 'text-fuchsia-950',
    softBorder: 'border-fuchsia-200/80',
    activeCardBg: 'bg-fuchsia-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-fuchsia-400/80',
    accentText: 'text-fuchsia-700',
    swatchBg: 'bg-fuchsia-500',
    focusRing: 'focus-visible:ring-fuchsia-500',
  },
  blue: {
    id: 'blue',
    solidBg: 'bg-blue-600/95',
    solidHover: 'hover:bg-blue-700',
    solidText: 'text-white',
    softBg: 'bg-blue-50/75',
    softHover: 'hover:bg-blue-100/80',
    softText: 'text-blue-950',
    softBorder: 'border-blue-200/80',
    activeCardBg: 'bg-blue-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-blue-400/80',
    accentText: 'text-blue-700',
    swatchBg: 'bg-blue-500',
    focusRing: 'focus-visible:ring-blue-500',
  },
  orange: {
    id: 'orange',
    solidBg: 'bg-orange-600/95',
    solidHover: 'hover:bg-orange-700',
    solidText: 'text-white',
    softBg: 'bg-orange-50/75',
    softHover: 'hover:bg-orange-100/80',
    softText: 'text-orange-950',
    softBorder: 'border-orange-200/80',
    activeCardBg: 'bg-orange-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-orange-400/80',
    accentText: 'text-orange-700',
    swatchBg: 'bg-orange-500',
    focusRing: 'focus-visible:ring-orange-500',
  },
  violet: {
    id: 'violet',
    solidBg: 'bg-violet-600/95',
    solidHover: 'hover:bg-violet-700',
    solidText: 'text-white',
    softBg: 'bg-violet-50/75',
    softHover: 'hover:bg-violet-100/80',
    softText: 'text-violet-950',
    softBorder: 'border-violet-200/80',
    activeCardBg: 'bg-violet-50/80 backdrop-blur-lg',
    activeCardBorder: 'border-violet-400/80',
    accentText: 'text-violet-700',
    swatchBg: 'bg-violet-500',
    focusRing: 'focus-visible:ring-violet-500',
  },
};

const PALETTE_ORDER = [
  PALETTES.indigo,
  PALETTES.amber,
  PALETTES.emerald,
  PALETTES.rose,
  PALETTES.sky,
  PALETTES.teal,
  PALETTES.fuchsia,
  PALETTES.blue,
  PALETTES.orange,
  PALETTES.violet,
];

const KNOWN_DEPT_COLORS: Record<string, DepartmentTheme> = {
  VAPES: PALETTES.indigo,
  'WRAPS, BLUNTS & PAPERS': PALETTES.amber,
  CIGARETTES: PALETTES.orange,
  'HOOKAH FLAVOR': PALETTES.violet,
  'HOOKAH FLAVORS': PALETTES.violet,
  'SMOKING ACCESSORIES': PALETTES.emerald,
  'SODA & CANDIES': PALETTES.rose,
  'PHONE, SPEAKERS, ACCESSORIES': PALETTES.sky,
  'THC PRODUCTS': PALETTES.teal,
  'BONGS & GLASS': PALETTES.fuchsia,
  'OTHER / GENERAL': PALETTES.blue,
};

export function getDepartmentTheme(department: string, fallbackIndex = 0): DepartmentTheme {
  const key = department.trim().toUpperCase();
  if (KNOWN_DEPT_COLORS[key]) {
    return KNOWN_DEPT_COLORS[key];
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return PALETTE_ORDER[(hash + fallbackIndex) % PALETTE_ORDER.length];
}
