import { RotateCcw } from 'lucide-react';
import type { OrderRecord } from '../types/inventory';
import { getDepartmentTheme } from '../utils/departmentTheme';

interface OrderHistoryViewProps {
  history: OrderRecord[];
  onRequeueOrder: (record: OrderRecord) => void;
  onGoToOrders: () => void;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function OrderHistoryView({ history, onRequeueOrder, onGoToOrders }: OrderHistoryViewProps) {
  if (history.length === 0) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl w-full">
        <div className="ios-glass-panel border rounded-3xl py-16 px-6 text-center">
          <h2 className="text-base font-bold text-slate-900">No past orders logged yet</h2>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            Once you send your supplier order, tap "Mark Ordered & Log" in the Order List to save a
            copy here so you can re-order it anytime in one tap.
          </p>
          <button
            type="button"
            onClick={onGoToOrders}
            className="mt-5 inline-flex items-center px-5 min-h-[44px] text-xs font-semibold text-white bg-indigo-600/95 rounded-2xl hover:bg-indigo-700 shadow-sm transition-colors"
          >
            Open Order List
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl w-full space-y-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Order History</h2>
        <p className="text-sm text-slate-600 font-mono tabular-nums">
          {history.length} logged {history.length === 1 ? 'order' : 'orders'}
        </p>
      </div>

      <div className="space-y-4">
        {history.map((record) => (
          <article
            key={record.id}
            className="ios-glass-panel border rounded-3xl overflow-hidden"
          >
            <div className="px-4 py-3.5 bg-white/45 border-b border-white/65 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{record.note}</h3>
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 font-mono tabular-nums mt-0.5">
                  <span>{formatDateTime(record.receivedAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {record.totalLines} {record.totalLines === 1 ? 'item' : 'items'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-emerald-700">{record.totalUnits} units</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onRequeueOrder(record)}
                className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] text-xs font-semibold text-indigo-700 bg-white/80 hover:bg-white border border-white rounded-xl shadow-xs transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Order Again</span>
              </button>
            </div>

            <div className="divide-y divide-white/55">
              {record.items.map((item) => {
                const theme = getDepartmentTheme(item.department || 'VAPES');
                return (
                  <div
                    key={`${record.id}-${item.itemId}`}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{item.fullName}</div>
                      <div className="text-[11px] text-slate-600 flex items-center gap-1.5 mt-0.5">
                        <span className={`font-semibold ${theme.accentText}`}>
                          {item.department || 'VAPES'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{item.brand}</span>
                      </div>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums text-slate-900 shrink-0">
                      x{item.quantity}
                    </span>
                  </div>
                );
              })}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
