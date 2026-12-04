import { useId } from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'w-8 h-8', text: 'text-[16px]', gap: 'gap-2.5' },
  md: { box: 'w-12 h-12', text: 'text-xl', gap: 'gap-3' },
  lg: { box: 'w-14 h-14', text: 'text-2xl', gap: 'gap-3.5' },
} as const;

export function BrandLogo({
  size = 'sm',
  showWordmark = false,
  className = '',
}: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `ss-bg-${uid}`;
  const sheenGradId = `ss-sheen-${uid}`;
  const sheetGradId = `ss-sheet-${uid}`;
  const checkGradId = `ss-check-${uid}`;
  const sizing = SIZE_MAP[size];

  return (
    <span className={`inline-flex items-center ${sizing.gap} ${className}`}>
      <svg
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${sizing.box} shrink-0 drop-shadow-[0_6px_14px_rgba(79,70,229,0.24)]`}
        aria-hidden="true"
      >
        <defs>
          {/* DESIGN.md primary accent (#4f46e5) flowing into daylight sky */}
          <linearGradient id={bgGradId} x1="4" y1="3" x2="45" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4f46e5" />
            <stop offset="56%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#0ea5e9" />
          </linearGradient>

          {/* Atmospheric Glass top specular highlight */}
          <linearGradient id={sheenGradId} x1="24" y1="1" x2="24" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.46" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>

          {/* Frosted front inventory sheet */}
          <linearGradient id={sheetGradId} x1="12" y1="12" x2="36" y2="39" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="100%" stopColor="#eef4ff" stopOpacity="0.88" />
          </linearGradient>

          {/* DESIGN.md semantic positive (#059669) order-ready seal */}
          <linearGradient id={checkGradId} x1="29" y1="28" x2="42" y2="41" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#10b981" />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>
        </defs>

        {/* Luminous Squircle Tile */}
        <rect x="2" y="2" width="44" height="44" rx="13" fill={`url(#${bgGradId})`} />
        <rect x="2.75" y="2.75" width="42.5" height="21" rx="12" fill={`url(#${sheenGradId})`} />
        <rect
          x="2.75"
          y="2.75"
          width="42.5"
          height="42.5"
          rx="12.25"
          stroke="#ffffff"
          strokeOpacity="0.42"
          strokeWidth="1.5"
        />

        {/* Back Translucent Glass Sheet (layered depth) */}
        <rect
          x="15"
          y="9.5"
          width="21"
          height="24"
          rx="5"
          fill="#ffffff"
          fillOpacity="0.26"
          stroke="#ffffff"
          strokeOpacity="0.48"
          strokeWidth="1"
        />

        {/* Front Frosted Inventory Sheet */}
        <rect
          x="11"
          y="14"
          width="22"
          height="24.5"
          rx="5.5"
          fill={`url(#${sheetGradId})`}
          stroke="#ffffff"
          strokeWidth="1"
        />

        {/* Precision Ledger Rows (tabular inventory bars) */}
        <rect x="15.5" y="19.5" width="13" height="2.6" rx="1.3" fill="#4f46e5" />
        <rect x="15.5" y="24.8" width="9.5" height="2.4" rx="1.2" fill="#64748b" fillOpacity="0.6" />
        <rect x="15.5" y="29.9" width="7" height="2.4" rx="1.2" fill="#94a3b8" fillOpacity="0.65" />

        {/* Emerald Live Order Check Seal */}
        <circle
          cx="33.5"
          cy="34"
          r="7"
          fill={`url(#${checkGradId})`}
          stroke="#ffffff"
          strokeWidth="1.75"
        />
        <path
          d="M30.5 34.1L32.5 36.1L36.7 31.9"
          stroke="#ffffff"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showWordmark && (
        <span
          className={`${sizing.text} font-bold tracking-[-0.025em] leading-none whitespace-nowrap`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          <span className="text-slate-900">Stock</span>
          <span className="text-indigo-600">Sheet</span>
        </span>
      )}
    </span>
  );
}
