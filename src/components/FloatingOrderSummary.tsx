import { ArrowUpRight, ClipboardList } from 'lucide-react';

interface FloatingOrderSummaryProps {
  uniqueSkuCount: number;
  totalUnits: number;
  onOpenOrderList: () => void;
}

export function FloatingOrderSummary({
  uniqueSkuCount,
  totalUnits,
  onOpenOrderList,
}: FloatingOrderSummaryProps) {
  const hasOrders = totalUnits > 0;

  return (
    <aside
      aria-label="Order Summary"
      className="fixed bottom-[86px] right-3 sm:right-5 lg:bottom-5 xl:right-[332px] z-30 pointer-events-auto"
    >
      <button
        type="button"
        data-glass="plain"
        onClick={onOpenOrderList}
        aria-label={`Order Summary: ${uniqueSkuCount} unique SKUs, ${totalUnits} total units. Open Order List.`}
        className={`group flex items-center gap-3 pl-2.5 pr-4 py-2 rounded-full liquid-glass-dock text-left transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
          hasOrders ? 'ring-1 ring-indigo-500/30' : ''
        }`}
      >
        <div
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            hasOrders
              ? 'bg-indigo-600/88 text-white shadow-xs ring-1 ring-white/50'
              : 'bg-white/55 text-slate-600 border border-white/80'
          }`}
          aria-hidden="true"
        >
          <ClipboardList className="w-4 h-4" />
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-700 whitespace-nowrap">
              Order Summary
            </span>
            <ArrowUpRight
              className="w-3.5 h-3.5 text-slate-500 group-hover:text-indigo-700 transition-colors shrink-0"
              aria-hidden="true"
            />
          </div>

          <div className="mt-0.5 flex items-baseline gap-2.5 font-mono tabular-nums">
            <div className="flex items-baseline gap-1">
              <span
                className={`text-sm font-bold ${hasOrders ? 'text-slate-950' : 'text-slate-600'}`}
              >
                {uniqueSkuCount}
              </span>
              <span className="font-sans text-[11px] font-medium text-slate-600">
                {uniqueSkuCount === 1 ? 'SKU' : 'SKUs'}
              </span>
            </div>

            <span className="text-slate-400/80 text-xs" aria-hidden="true">
              /
            </span>

            <div className="flex items-baseline gap-1">
              <span
                className={`text-sm font-bold ${hasOrders ? 'text-indigo-700' : 'text-slate-600'}`}
              >
                {totalUnits}
              </span>
              <span className="font-sans text-[11px] font-medium text-slate-600">
                {totalUnits === 1 ? 'Unit' : 'Units'}
              </span>
            </div>
          </div>
        </div>
      </button>
    </aside>
  );
}
