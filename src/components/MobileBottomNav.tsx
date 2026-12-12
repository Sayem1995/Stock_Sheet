import { ClipboardList, History, LayoutGrid, Search } from 'lucide-react';
import type { AppView } from '../types/inventory';

interface MobileBottomNavProps {
  activeView: AppView;
  totalOrderUnits: number;
  onSelectView: (view: AppView) => void;
  onQuickSearch: () => void;
}

export function MobileBottomNav({
  activeView,
  totalOrderUnits,
  onSelectView,
  onQuickSearch,
}: MobileBottomNavProps) {
  return (
    <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 pointer-events-none">
      <nav
        aria-label="Mobile navigation"
        className="pointer-events-auto max-w-md mx-auto liquid-glass-dock rounded-full p-1.5 grid grid-cols-4 gap-1"
      >
        <button
          type="button"
          data-glass="plain"
          onClick={() => onSelectView('inventory')}
          aria-current={activeView === 'inventory' ? 'page' : undefined}
          className={`min-h-[50px] px-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold rounded-full transition-all duration-150 active:scale-95 ${
            activeView === 'inventory'
              ? 'liquid-glass-dock-active text-indigo-700'
              : 'text-slate-900/80 hover:text-slate-950 hover:bg-white/30'
          }`}
        >
          <LayoutGrid
            className="w-[21px] h-[21px]"
            strokeWidth={activeView === 'inventory' ? 2.4 : 2}
            aria-hidden="true"
          />
          <span className="leading-none whitespace-nowrap">Catalog</span>
        </button>

        <button
          type="button"
          data-glass="plain"
          onClick={() => onSelectView('orders')}
          aria-current={activeView === 'orders' ? 'page' : undefined}
          className={`min-h-[50px] px-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold rounded-full transition-all duration-150 active:scale-95 ${
            activeView === 'orders'
              ? 'liquid-glass-dock-active text-rose-600'
              : 'text-slate-900/80 hover:text-slate-950 hover:bg-white/30'
          }`}
        >
          <span className="relative inline-flex items-center justify-center">
            <ClipboardList
              className="w-[21px] h-[21px]"
              strokeWidth={activeView === 'orders' ? 2.4 : 2}
              aria-hidden="true"
            />
            {totalOrderUnits > 0 && (
              <span className="absolute -top-1.5 -right-3.5 min-w-[18px] h-[16px] px-1 rounded-full bg-rose-600/95 text-white font-mono text-[10px] font-bold tabular-nums flex items-center justify-center shadow-xs ring-1 ring-white/80">
                {totalOrderUnits}
              </span>
            )}
          </span>
          <span className="leading-none whitespace-nowrap">Orders</span>
        </button>

        <button
          type="button"
          data-glass="plain"
          onClick={() => onSelectView('history')}
          aria-current={activeView === 'history' ? 'page' : undefined}
          className={`min-h-[50px] px-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold rounded-full transition-all duration-150 active:scale-95 ${
            activeView === 'history'
              ? 'liquid-glass-dock-active text-emerald-700'
              : 'text-slate-900/80 hover:text-slate-950 hover:bg-white/30'
          }`}
        >
          <History
            className="w-[21px] h-[21px]"
            strokeWidth={activeView === 'history' ? 2.4 : 2}
            aria-hidden="true"
          />
          <span className="leading-none whitespace-nowrap">History</span>
        </button>

        <button
          type="button"
          data-glass="plain"
          onClick={onQuickSearch}
          aria-label="Search all products"
          className="min-h-[50px] px-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold rounded-full text-slate-900/80 hover:text-indigo-700 hover:bg-white/35 transition-all duration-150 active:scale-95"
        >
          <Search className="w-[21px] h-[21px]" strokeWidth={2.1} aria-hidden="true" />
          <span className="leading-none whitespace-nowrap">Search</span>
        </button>
      </nav>
    </div>
  );
}
