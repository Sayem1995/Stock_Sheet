import { ChevronDown, Menu, Mic, Plus, Upload } from 'lucide-react';
import type { AppView } from '../types/inventory';
import { getDepartmentTheme } from '../utils/departmentTheme';

interface TopBarProps {
  activeView: AppView;
  selectedDepartment: string;
  selectedBrand: string;
  onOpenMobileMenu: () => void;
  onOpenVoiceAssistant: () => void;
  onOpenImport: () => void;
  onOpenAddItem: () => void;
}

export function TopBar({
  activeView,
  selectedDepartment,
  selectedBrand,
  onOpenMobileMenu,
  onOpenVoiceAssistant,
  onOpenImport,
  onOpenAddItem,
}: TopBarProps) {
  const activeTheme =
    selectedDepartment !== 'ALL' ? getDepartmentTheme(selectedDepartment) : null;

  const mobileLabel =
    activeView === 'inventory'
      ? selectedBrand !== 'ALL'
        ? selectedBrand
        : selectedDepartment === 'ALL'
          ? 'All Categories'
          : selectedDepartment
      : activeView === 'orders'
        ? 'Order List'
        : 'Order History';

  return (
    <header className="sticky top-0 z-30 h-14 ios-glass-bar border-b px-3 sm:px-6 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open categories and navigation menu"
          className="lg:hidden min-w-[44px] min-h-[44px] -ml-1.5 inline-flex items-center justify-center text-slate-700 hover:text-slate-950 hover:bg-white/60 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 shrink-0"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Mobile Active Category / View Trigger */}
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Switch category or subcategory"
          className="lg:hidden inline-flex items-center gap-1.5 min-w-0 min-h-[40px] pr-2 rounded-xl text-left hover:bg-white/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          {activeView === 'inventory' && activeTheme && (
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/80 ${activeTheme.swatchBg}`}
              aria-hidden="true"
            />
          )}
          <span
            className="text-sm font-bold tracking-tight text-slate-900 truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {mobileLabel}
          </span>
          {activeView === 'inventory' && (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          )}
        </button>

        {/* Desktop Breadcrumb */}
        <div className="hidden lg:flex items-center gap-2 text-sm min-w-0">
          <span className="text-slate-500 whitespace-nowrap shrink-0">
            {activeView === 'inventory'
              ? 'Order Catalog'
              : activeView === 'orders'
                ? 'Order List'
                : 'Order History'}
          </span>
          <span className="text-slate-400/80 shrink-0" aria-hidden="true">
            /
          </span>
          {activeView === 'inventory' ? (
            <>
              <span
                className={`inline-flex items-center gap-2 font-semibold truncate ${
                  selectedBrand === 'ALL'
                    ? activeTheme
                      ? activeTheme.accentText
                      : 'text-slate-900'
                    : 'text-slate-600'
                }`}
              >
                {activeTheme && (
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/80 ${activeTheme.swatchBg}`}
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">
                  {selectedDepartment === 'ALL' ? 'All Categories' : selectedDepartment}
                </span>
              </span>
              {selectedBrand !== 'ALL' && (
                <>
                  <span className="text-slate-400/80 shrink-0" aria-hidden="true">
                    /
                  </span>
                  <h1 className="font-bold text-slate-900 truncate">{selectedBrand}</h1>
                </>
              )}
            </>
          ) : (
            <h1 className="font-bold text-slate-900 truncate">
              {activeView === 'orders' ? 'Active Purchase Order' : 'Past Orders'}
            </h1>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenVoiceAssistant}
          aria-label="Open Voice AI assistant to add products"
          className="inline-flex items-center gap-1.5 px-3 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-white bg-gradient-to-r from-indigo-500 via-fuchsia-500 to-sky-500 hover:brightness-105 rounded-xl shadow-sm ring-1 ring-white/35 transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-500"
        >
          <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Voice AI</span>
        </button>

        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-1.5 px-3 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-slate-700 bg-white/70 hover:bg-white/95 border border-white/85 rounded-xl shadow-xs transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Import Sheet</span>
          <span className="sm:hidden">Import</span>
        </button>

        <button
          type="button"
          onClick={onOpenAddItem}
          className={`inline-flex items-center gap-1.5 px-3.5 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-white rounded-xl shadow-sm ring-1 ring-white/25 transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 ${
            activeTheme
              ? `${activeTheme.solidBg} ${activeTheme.solidHover} ${activeTheme.focusRing}`
              : 'bg-indigo-600/95 hover:bg-indigo-700 focus-visible:ring-indigo-500'
          }`}
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Add Item</span>
        </button>
      </div>
    </header>
  );
}
