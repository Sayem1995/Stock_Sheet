import { useState } from 'react';
import brandLogoImg from '../assets/images/stocksheet_minimal_logo_1797112622072.jpg';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'w-8 h-8', text: 'text-[16px]', gap: 'gap-2.5', fallbackText: 'text-xs' },
  md: { box: 'w-12 h-12', text: 'text-xl', gap: 'gap-3', fallbackText: 'text-base' },
  lg: { box: 'w-14 h-14', text: 'text-2xl', gap: 'gap-3.5', fallbackText: 'text-lg' },
} as const;

export function BrandLogo({
  size = 'sm',
  showWordmark = false,
  className = '',
}: BrandLogoProps) {
  const [imageError, setImageError] = useState(false);
  const sizing = SIZE_MAP[size];

  return (
    <span className={`inline-flex items-center ${sizing.gap} ${className}`}>
      <span
        className={`relative ${sizing.box} shrink-0 rounded-[28%] overflow-hidden ring-1 ring-white/75 shadow-[0_6px_16px_rgba(79,70,229,0.24)] bg-gradient-to-br from-indigo-600 via-blue-500 to-sky-400 inline-flex items-center justify-center`}
      >
        {!imageError ? (
          <img
            src={brandLogoImg}
            alt="StockSheet logo"
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="w-full h-full object-cover scale-[1.06] select-none"
          />
        ) : (
          <span
            className={`${sizing.fallbackText} font-bold tracking-tight text-white select-none`}
            style={{ fontFamily: 'var(--font-display)' }}
            aria-hidden="true"
          >
            SS
          </span>
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[28%] ring-1 ring-inset ring-white/45"
        />
      </span>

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
