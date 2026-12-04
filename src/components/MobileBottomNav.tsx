import { ClipboardList, History, LayoutGrid } from 'lucide-react';
import type { AppView } from '../types/inventory';

interface MobileBottomNavProps {
  activeView: AppView;
  totalOrderUnits: number;
  onSelectView: (view: AppView) => void;
}

export function MobileBottomNav({
  activeView,
  totalOrderUnits,
  onSelectView,
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[62px] pb-[env(safe-area-inset-bottom)] ios-glass-bar border-t grid grid-cols-3 gap-1.5 px-2 pt-1.5"
    >
      <button
        type="button"
        data-glass={activeView === 'inventory' ? undefined : 'plain'}
        onClick={() => onSelectView('inventory')}
        aria-current={activeView === 'inventory' ? 'page' : undefined}
        className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold rounded-2xl transition-all ${
          activeView === 'inventory'
            ? 'bg-white/75 text-indigo-600'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <LayoutGrid className="w-5 h-5" aria-hidden="true" />
        <span>Catalog</span>
      </button>

      <button
        type="button"
        data-glass={activeView === 'orders' ? undefined : 'plain'}
        onClick={() => onSelectView('orders')}
        aria-current={activeView === 'orders' ? 'page' : undefined}
        className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold rounded-2xl transition-all ${
          activeView === 'orders'
            ? 'bg-white/75 text-rose-600'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <span className="relative inline-flex items-center justify-center">
          <ClipboardList className="w-5 h-5" aria-hidden="true" />
          {totalOrderUnits > 0 && (
            <span className="absolute -top-1.5 -right-4 min-w-[18px] h-[16px] px-1 rounded-full bg-rose-600 text-white font-mono text-[10px] font-bold tabular-nums flex items-center justify-center shadow-xs">
              {totalOrderUnits}
            </span>
          )}
        </span>
        <span>Order List</span>
      </button>

      <button
        type="button"
        data-glass={activeView === 'history' ? undefined : 'plain'}
        onClick={() => onSelectView('history')}
        aria-current={activeView === 'history' ? 'page' : undefined}
        className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold rounded-2xl transition-all ${
          activeView === 'history'
            ? 'bg-white/75 text-emerald-600'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <History className="w-5 h-5" aria-hidden="true" />
        <span>History</span>
      </button>
    </nav>
  );
}
