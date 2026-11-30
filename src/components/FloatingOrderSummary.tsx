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
      className="fixed bottom-[72px] right-3 sm:right-5 lg:bottom-5 xl:right-[332px] z-30 pointer-events-auto"
    >
      <button
        type="button"
        onClick={onOpenOrderList}
        aria-label={`Order Summary: ${uniqueSkuCount} unique SKUs, ${totalUnits} total units. Open Order List.`}
        className={`group flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl ios-glass-modal text-left transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
          hasOrders ? 'ring-1 ring-indigo-500/25' : ''
        }`}
      >
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
            hasOrders
              ? 'bg-indigo-600/95 text-white shadow-xs'
              : 'bg-white/80 text-slate-500 border border-white'
          }`}
          aria-hidden="true"
        >
          <ClipboardList className="w-4 h-4" />
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-600 whitespace-nowrap">
              Order Summary
            </span>
            <ArrowUpRight
              className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 transition-colors shrink-0"
              aria-hidden="true"
            />
          </div>

          <div className="mt-0.5 flex items-baseline gap-3 font-mono tabular-nums">
            <div className="flex items-baseline gap-1">
              <span
                className={`text-sm font-bold ${hasOrders ? 'text-slate-950' : 'text-slate-500'}`}
              >
                {uniqueSkuCount}
              </span>
              <span className="font-sans text-[11px] font-medium text-slate-500">
                {uniqueSkuCount === 1 ? 'SKU' : 'SKUs'}
              </span>
            </div>

            <span className="text-slate-300 text-xs" aria-hidden="true">
              /
            </span>

            <div className="flex items-baseline gap-1">
              <span
                className={`text-sm font-bold ${hasOrders ? 'text-indigo-700' : 'text-slate-500'}`}
              >
                {totalUnits}
              </span>
              <span className="font-sans text-[11px] font-medium text-slate-500">
                {totalUnits === 1 ? 'Unit' : 'Units'}
              </span>
            </div>
          </div>
        </div>
      </button>
    </aside>
  );
}
