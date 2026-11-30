import { Check, CheckCheck, Copy, FileSpreadsheet, Minus, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { InventoryItem } from '../types/inventory';
import { getDepartmentTheme } from '../utils/departmentTheme';
import { buildDistributorOrderText } from '../utils/inventory';

interface OrderRailProps {
  orderItems: InventoryItem[];
  onUpdateOrderQty: (id: string, qty: number) => void;
  onExportWorkbook: () => void;
  onOpenCompleteModal: () => void;
  onOpenFullOrderView: () => void;
  onRequestClearOrders: () => void;
}

export function OrderRail({
  orderItems,
  onUpdateOrderQty,
  onExportWorkbook,
  onOpenCompleteModal,
  onOpenFullOrderView,
  onRequestClearOrders,
}: OrderRailProps) {
  const [copied, setCopied] = useState(false);

  const totalUnits = orderItems.reduce((sum, i) => sum + i.orderQty, 0);

  const groupedByDept = new Map<string, Map<string, InventoryItem[]>>();
  for (const item of orderItems) {
    let brandMap = groupedByDept.get(item.department);
    if (!brandMap) {
      brandMap = new Map<string, InventoryItem[]>();
      groupedByDept.set(item.department, brandMap);
    }
    const list = brandMap.get(item.brand) ?? [];
    list.push(item);
    brandMap.set(item.brand, list);
  }

  const handleCopy = async () => {
    const text = buildDistributorOrderText(orderItems);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <aside
      aria-label="Order List Summary"
      className="hidden xl:flex flex-col w-[312px] shrink-0 ios-glass-panel border-l h-[calc(100vh-3.5rem)] sticky top-14"
    >
      <div className="px-4 py-3.5 border-b border-white/65 flex items-center justify-between gap-2 shrink-0 bg-white/30">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Order List</h2>
          <p className="text-xs text-slate-600 font-mono tabular-nums">
            {orderItems.length} {orderItems.length === 1 ? 'item' : 'items'} · {totalUnits}{' '}
            {totalUnits === 1 ? 'unit' : 'units'}
          </p>
        </div>
        {orderItems.length > 0 && (
          <button
            type="button"
            onClick={onOpenFullOrderView}
            className="px-2.5 py-1.5 text-xs font-semibold text-indigo-700 bg-white/75 hover:bg-white border border-white/85 rounded-xl shadow-xs transition-colors whitespace-nowrap shrink-0"
          >
            Full View
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 py-3">
        {orderItems.length === 0 ? (
          <div className="py-12 text-center px-3">
            <p className="text-sm font-semibold text-slate-800">Your order list is empty</p>
            <p className="mt-1 text-xs text-slate-600">
              Tap any item card in any category to start building your order.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {Array.from(groupedByDept.entries()).map(([dept, brandMap]) => {
              const theme = getDepartmentTheme(dept);
              return (
                <div key={dept} className="space-y-2.5">
                  <div
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-white/70 text-[11px] font-bold ${theme.softBg} ${theme.softText}`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${theme.swatchBg}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{dept}</span>
                  </div>

                  {Array.from(brandMap.entries()).map(([brand, brandItems]) => (
                    <div key={`${dept}-${brand}`} className="px-1">
                      <div className="pb-1 mb-1.5 border-b border-white/60">
                        <span className="text-xs font-semibold text-slate-700 truncate block">
                          {brand}
                        </span>
                      </div>
                      <ul className="space-y-1.5">
                        {brandItems.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center justify-between gap-2 text-xs py-0.5"
                          >
                            <span className="text-slate-900 font-medium truncate" title={item.fullName}>
                              {item.flavor}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateOrderQty(item.id, Math.max(0, item.orderQty - 1))
                                }
                                aria-label={`Decrease queued order for ${item.fullName}`}
                                className="w-6 h-6 inline-flex items-center justify-center rounded-lg bg-white/80 border border-white text-slate-700 hover:bg-white"
                              >
                                <Minus className="w-3 h-3" aria-hidden="true" />
                              </button>
                              <span className="w-6 text-center font-mono font-bold tabular-nums text-slate-900">
                                {item.orderQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => onUpdateOrderQty(item.id, item.orderQty + 1)}
                                aria-label={`Increase queued order for ${item.fullName}`}
                                className={`w-6 h-6 inline-flex items-center justify-center rounded-lg ${theme.softBg} ${theme.softText} ${theme.softHover}`}
                              >
                                <Plus className="w-3 h-3" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onUpdateOrderQty(item.id, 0)}
                                aria-label={`Remove ${item.fullName} from order list`}
                                className="w-6 h-6 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50/80"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {orderItems.length > 0 && (
        <div className="p-3.5 border-t border-white/65 bg-white/40 space-y-2 shrink-0">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white/80 hover:bg-white border border-white rounded-xl shadow-xs transition-colors whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Copy Text</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onExportWorkbook}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-900 bg-emerald-100/75 hover:bg-emerald-100 border border-white rounded-xl shadow-xs transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Export .xlsx</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenCompleteModal}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-white bg-indigo-600/95 hover:bg-indigo-700 rounded-xl shadow-sm ring-1 ring-white/25 transition-colors whitespace-nowrap"
          >
            <CheckCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Mark Ordered & Log</span>
          </button>

          <button
            type="button"
            onClick={onRequestClearOrders}
            className="w-full py-1 text-xs font-medium text-slate-600 hover:text-rose-700 transition-colors"
          >
            Clear order list
          </button>
        </div>
      )}
    </aside>
  );
}
