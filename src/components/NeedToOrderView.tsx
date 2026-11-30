import { Check, CheckCheck, Copy, Download, FileSpreadsheet, Minus, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { InventoryItem } from '../types/inventory';
import { getDepartmentTheme } from '../utils/departmentTheme';
import { buildDistributorOrderText, parseNonNegativeInt } from '../utils/inventory';

interface NeedToOrderViewProps {
  orderItems: InventoryItem[];
  orderDepartmentFilter: string;
  onChangeOrderDepartmentFilter: (dept: string) => void;
  poNote: string;
  onChangePoNote: (note: string) => void;
  onUpdateOrderQty: (id: string, qty: number) => void;
  onExportOrderCsv: () => void;
  onExportWorkbook: () => void;
  onRequestComplete: () => void;
  onRequestClearOrders: () => void;
  onGoToCatalog: () => void;
}

export function NeedToOrderView({
  orderItems,
  orderDepartmentFilter,
  onChangeOrderDepartmentFilter,
  poNote,
  onChangePoNote,
  onUpdateOrderQty,
  onExportOrderCsv,
  onExportWorkbook,
  onRequestComplete,
  onRequestClearOrders,
  onGoToCatalog,
}: NeedToOrderViewProps) {
  const [copied, setCopied] = useState(false);

  const departmentsWithOrders = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of orderItems) {
      if (!seen.has(item.department)) {
        seen.add(item.department);
        list.push(item.department);
      }
    }
    return list;
  }, [orderItems]);

  const effectiveDeptFilter =
    orderDepartmentFilter !== 'ALL' && departmentsWithOrders.includes(orderDepartmentFilter)
      ? orderDepartmentFilter
      : 'ALL';

  const scopedItems = useMemo(
    () =>
      effectiveDeptFilter === 'ALL'
        ? orderItems
        : orderItems.filter((i) => i.department === effectiveDeptFilter),
    [orderItems, effectiveDeptFilter]
  );

  const totalUnits = scopedItems.reduce((sum, i) => sum + i.orderQty, 0);
  const distributorText = buildDistributorOrderText(orderItems, poNote, effectiveDeptFilter);

  const groupedByDept = useMemo(() => {
    const map = new Map<string, Map<string, InventoryItem[]>>();
    for (const item of scopedItems) {
      let brandMap = map.get(item.department);
      if (!brandMap) {
        brandMap = new Map<string, InventoryItem[]>();
        map.set(item.department, brandMap);
      }
      const list = brandMap.get(item.brand) ?? [];
      list.push(item);
      brandMap.set(item.brand, list);
    }
    return map;
  }, [scopedItems]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(distributorText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = distributorText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  if (orderItems.length === 0) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl w-full">
        <div className="ios-glass-panel border rounded-3xl py-16 px-6 text-center">
          <h2 className="text-base font-bold text-slate-900">Your order list is empty</h2>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            Choose any category from the sidebar and tap item cards to build your supplier order.
          </p>
          <button
            type="button"
            onClick={onGoToCatalog}
            className="mt-5 inline-flex items-center px-5 min-h-[44px] text-xs font-semibold text-white bg-indigo-600/95 rounded-2xl hover:bg-indigo-700 shadow-sm transition-colors"
          >
            Browse Order Catalog
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-6xl w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            {effectiveDeptFilter === 'ALL'
              ? 'Active Order List'
              : `Order List — ${effectiveDeptFilter}`}
          </h2>
          <p className="text-sm text-slate-600 font-mono tabular-nums">
            {scopedItems.length} {scopedItems.length === 1 ? 'item' : 'items'} · {totalUnits}{' '}
            {totalUnits === 1 ? 'unit' : 'units'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRequestClearOrders}
            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-slate-700 bg-white/75 hover:bg-white border border-white/85 rounded-xl hover:text-rose-700 shadow-xs transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear List</span>
          </button>

          <button
            type="button"
            onClick={onExportOrderCsv}
            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-slate-700 bg-white/75 hover:bg-white border border-white/85 rounded-xl shadow-xs transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={onExportWorkbook}
            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-emerald-900 bg-emerald-100/75 hover:bg-emerald-100 border border-white/85 rounded-xl shadow-xs transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export .xlsx</span>
          </button>

          <button
            type="button"
            onClick={onRequestComplete}
            className="inline-flex items-center gap-1.5 px-4 min-h-[40px] sm:min-h-[36px] text-xs font-bold text-white bg-indigo-600/95 rounded-xl hover:bg-indigo-700 shadow-sm ring-1 ring-white/25 transition-colors whitespace-nowrap"
          >
            <CheckCheck className="w-4 h-4" aria-hidden="true" />
            <span>
              {effectiveDeptFilter === 'ALL'
                ? 'Mark Ordered & Log'
                : `Mark ${effectiveDeptFilter} Ordered`}
            </span>
          </button>
        </div>
      </div>

      {/* Clean Liquid-Glass Category Filter Buttons (Zero Numbers) */}
      {departmentsWithOrders.length > 1 && (
        <div
          role="tablist"
          aria-label="Filter order list by category"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={effectiveDeptFilter === 'ALL'}
            onClick={() => onChangeOrderDepartmentFilter('ALL')}
            className={`px-3.5 min-h-[38px] text-xs font-semibold rounded-xl border transition-all whitespace-nowrap shrink-0 ${
              effectiveDeptFilter === 'ALL'
                ? 'bg-slate-900/90 text-white border-slate-900/50 shadow-sm'
                : 'bg-white/70 text-slate-700 border-white/85 hover:bg-white'
            }`}
          >
            All Categories
          </button>
          {departmentsWithOrders.map((dept) => {
            const active = effectiveDeptFilter === dept;
            const theme = getDepartmentTheme(dept);
            return (
              <button
                key={dept}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeOrderDepartmentFilter(dept)}
                className={`inline-flex items-center gap-1.5 px-3.5 min-h-[38px] text-xs font-semibold rounded-xl border transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? `${theme.solidBg} ${theme.solidText} border-transparent shadow-sm`
                    : `${theme.softBg} ${theme.softText} border-white/80 ${theme.softHover}`
                }`}
              >
                {!active && (
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${theme.swatchBg}`}
                    aria-hidden="true"
                  />
                )}
                <span>{dept}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-5">
          {Array.from(groupedByDept.entries()).map(([dept, brandMap]) => {
            const theme = getDepartmentTheme(dept);
            return (
              <div key={dept} className="space-y-3">
                <div
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl border border-white/75 backdrop-blur-md ${theme.softBg} ${theme.softText}`}
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${theme.swatchBg}`}
                    aria-hidden="true"
                  />
                  <h3 className="text-xs font-bold tracking-wide">{dept}</h3>
                </div>

                {Array.from(brandMap.entries()).map(([brand, brandItems]) => (
                  <div
                    key={`${dept}-${brand}`}
                    className="ios-glass-panel border rounded-2xl overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-white/45 border-b border-white/65">
                      <h4 className="text-xs font-bold text-slate-800">{brand}</h4>
                    </div>
                    <ul className="divide-y divide-white/60">
                      {brandItems.map((item) => (
                        <li
                          key={item.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/45 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 break-words">
                              {item.flavor}
                            </div>
                            {item.notes && (
                              <div className="text-xs text-slate-600 truncate">{item.notes}</div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateOrderQty(item.id, Math.max(0, item.orderQty - 1))
                              }
                              aria-label={`Decrease order for ${item.fullName}`}
                              className="w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-xl border border-white bg-white/80 text-slate-700 hover:bg-white shadow-xs"
                            >
                              <Minus className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                            </button>
                            <input
                              type="number"
                              min={0}
                              inputMode="numeric"
                              value={item.orderQty}
                              onChange={(e) =>
                                onUpdateOrderQty(item.id, parseNonNegativeInt(e.target.value))
                              }
                              aria-label={`Order quantity for ${item.fullName}`}
                              className={`w-14 h-10 sm:w-12 sm:h-8 text-center font-mono text-sm sm:text-xs font-bold tabular-nums border rounded-xl bg-white/95 ${theme.activeCardBorder} ${theme.softText} focus:outline-none focus:ring-2 ${theme.focusRing}`}
                            />
                            <button
                              type="button"
                              onClick={() => onUpdateOrderQty(item.id, item.orderQty + 1)}
                              aria-label={`Increase order for ${item.fullName}`}
                              className={`w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-xl ${theme.solidBg} ${theme.solidHover} ${theme.solidText} shadow-xs`}
                            >
                              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateOrderQty(item.id, 0)}
                              aria-label={`Remove ${item.fullName} from order list`}
                              className="w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center text-slate-500 hover:text-rose-700 hover:bg-rose-50/80 rounded-xl transition-colors"
                            >
                              <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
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

        <div className="lg:col-span-5 ios-glass-panel border rounded-3xl p-4 sm:p-5 space-y-4">
          <div>
            <label htmlFor="po-note-input" className="block text-xs font-bold text-slate-700 mb-1.5">
              Order Note / Supplier Name
            </label>
            <input
              id="po-note-input"
              type="text"
              value={poNote}
              onChange={(e) => onChangePoNote(e.target.value)}
              placeholder="e.g. Weekly wholesaler run — Friday"
              className="w-full px-3.5 py-2.5 text-sm ios-glass-input rounded-2xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-700">Distributor Message</span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600/95 hover:bg-indigo-700 rounded-xl shadow-xs transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy for SMS / WhatsApp</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-3.5 bg-white/70 border border-white/80 rounded-2xl font-mono text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-[380px] overflow-y-auto">
              {distributorText}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
