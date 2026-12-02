import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileSpreadsheet,
  FolderPlus,
  History,
  Layers,
  LayoutGrid,
  RotateCcw,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppView } from '../types/inventory';
import { getDepartmentTheme } from '../utils/departmentTheme';
import { groupSubcategoriesBySection } from '../utils/subcategorySections';

interface SidebarProps {
  activeView: AppView;
  selectedDepartment: string;
  selectedBrand: string;
  departments: string[];
  subcategoriesByDepartment: Record<string, string[]>;
  totalOrderUnits: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectView: (view: AppView) => void;
  onSelectDepartment: (department: string) => void;
  onSelectCategoryAndSubcategory: (department: string, subcategory: string) => void;
  onAddSubcategory: (department: string, subcategoryName: string) => void;
  onOpenManageTabs: () => void;
  onExportWorkbook: () => void;
  onRequestReset: () => void;
  isStoreOwner: boolean;
  teamCount: number;
  onOpenTeam: () => void;
}

interface PopoverPosition {
  top: number;
  left: number;
  maxHeight: number;
}

export function Sidebar({
  activeView,
  selectedDepartment,
  selectedBrand,
  departments,
  subcategoriesByDepartment,
  totalOrderUnits,
  mobileOpen,
  onCloseMobile,
  onSelectView,
  onSelectDepartment,
  onSelectCategoryAndSubcategory,
  onAddSubcategory,
  onOpenManageTabs,
  onExportWorkbook,
  onRequestReset,
  isStoreOwner,
  teamCount,
  onOpenTeam,
}: SidebarProps) {
  // Single-open dropdown state: at most one category dropdown is open at a time.
  const [expandedDept, setExpandedDept] = useState<string | null>(null);
  const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);
  const [addingForDept, setAddingForDept] = useState<string | null>(null);
  const [subcatDraft, setSubcatDraft] = useState('');
  const [subcatError, setSubcatError] = useState('');

  const desktopRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const mobileRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const desktopSidebarRef = useRef<HTMLElement>(null);
  const desktopPopoverRef = useRef<HTMLDivElement>(null);

  const computeDesktopPopoverPos = useCallback(
    (dept: string): PopoverPosition | null => {
      if (typeof window === 'undefined' || window.innerWidth < 1024) return null;
      const rowEl = desktopRowRefs.current.get(dept);
      if (!rowEl) return null;

      const rect = rowEl.getBoundingClientRect();
      const subcatCount = (subcategoriesByDepartment[dept] ?? []).length;
      // Estimate popover height (header + All Subcategories + items + New Subcategory)
      const estimatedHeight = Math.min(500, 62 + (subcatCount + 2) * 38 + 20);
      const viewportH = window.innerHeight;
      const margin = 14;
      const maxHeight = Math.max(220, Math.min(520, viewportH - margin * 2));
      const idealTop = rect.top - 8;
      const clampedTop = Math.max(margin, Math.min(idealTop, viewportH - Math.min(estimatedHeight, maxHeight) - margin));
      const left = Math.min(rect.right + 12, window.innerWidth - 284);

      return { top: clampedTop, left, maxHeight };
    },
    [subcategoriesByDepartment]
  );

  // Sync floating front popover position whenever expandedDept opens or viewport resizes/scrolls
  useEffect(() => {
    if (!expandedDept || mobileOpen) {
      setPopoverPos(null);
      return;
    }

    const update = () => {
      setPopoverPos(computeDesktopPopoverPos(expandedDept));
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [expandedDept, mobileOpen, computeDesktopPopoverPos]);

  // Auto-scroll opened mobile dropdown card cleanly into full view inside the drawer
  useEffect(() => {
    if (!mobileOpen || !expandedDept) return;
    const rowEl = mobileRowRefs.current.get(expandedDept);
    if (rowEl) {
      requestAnimationFrame(() => {
        rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  }, [mobileOpen, expandedDept]);

  // Close desktop front dropdown on Escape or outside click (while letting 1-click switching across sidebar categories)
  useEffect(() => {
    if (!expandedDept || mobileOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpandedDept(null);
        setAddingForDept(null);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (desktopPopoverRef.current?.contains(target)) return;
      if (desktopSidebarRef.current?.contains(target)) return;
      setExpandedDept(null);
      setAddingForDept(null);
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [expandedDept, mobileOpen]);

  // Close dropdown if its department was deleted
  useEffect(() => {
    if (expandedDept && !departments.includes(expandedDept)) {
      setExpandedDept(null);
    }
  }, [departments, expandedDept]);

  const resetSubcatForm = () => {
    setAddingForDept(null);
    setSubcatDraft('');
    setSubcatError('');
  };

  const handleNavClick = (view: AppView) => {
    setExpandedDept(null);
    resetSubcatForm();
    onSelectView(view);
    onCloseMobile();
  };

  const handleAllCategoriesClick = () => {
    setExpandedDept(null);
    resetSubcatForm();
    onSelectView('inventory');
    onSelectDepartment('ALL');
    onCloseMobile();
  };

  const handleCategoryButtonClick = (dept: string) => {
    const isAlreadyOpen = expandedDept === dept;
    const isAlreadyActiveAll =
      activeView === 'inventory' && selectedDepartment === dept && selectedBrand === 'ALL';

    if (isAlreadyOpen) {
      setExpandedDept(null);
      resetSubcatForm();
      if (mobileOpen && isAlreadyActiveAll) {
        onCloseMobile();
      }
      return;
    }

    onSelectView('inventory');
    onSelectDepartment(dept);
    setExpandedDept(dept);
    if (addingForDept && addingForDept !== dept) {
      resetSubcatForm();
    }
  };

  const handleToggleChevron = (dept: string) => {
    const nextExpanded = expandedDept === dept ? null : dept;
    setExpandedDept(nextExpanded);
    if (addingForDept && addingForDept !== nextExpanded) {
      resetSubcatForm();
    }
  };

  const handleSubcategoryClick = (dept: string, subcat: string) => {
    onSelectView('inventory');
    onSelectCategoryAndSubcategory(dept, subcat);
    setExpandedDept(null);
    resetSubcatForm();
    onCloseMobile();
  };

  const handleSubcategorySubmit = (e: React.FormEvent, dept: string) => {
    e.preventDefault();
    const clean = subcatDraft.trim();
    if (!clean) {
      setSubcatError('Enter a subcategory name.');
      return;
    }
    const existing = subcategoriesByDepartment[dept] ?? [];
    if (existing.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setSubcatError('Already exists in this category.');
      return;
    }
    onSelectView('inventory');
    onAddSubcategory(dept, clean);
    resetSubcatForm();
    setExpandedDept(null);
    onCloseMobile();
  };

  const renderSubcategoryMenuBody = (dept: string, index: number) => {
    const theme = getDepartmentTheme(dept, index);
    const isSelectedDept = activeView === 'inventory' && selectedDepartment === dept;
    const subcategories = subcategoriesByDepartment[dept] ?? [];
    const sectionedSubcategories = groupSubcategoriesBySection(
      dept,
      subcategories,
      (subcat) => subcat
    );
    const isAddingHere = addingForDept === dept;

    const renderSubcatButton = (subcat: string) => {
      const isActiveSubcat = isSelectedDept && selectedBrand === subcat;
      return (
        <button
          key={subcat}
          type="button"
          onClick={() => handleSubcategoryClick(dept, subcat)}
          aria-pressed={isActiveSubcat}
          className={`w-full flex items-center px-3 min-h-[38px] sm:min-h-[36px] text-xs font-medium rounded-xl transition-all duration-150 text-left ${
            isActiveSubcat
              ? `${theme.solidBg} ${theme.solidText} font-semibold shadow-xs`
              : 'text-slate-700 hover:bg-white/85 hover:text-slate-950'
          }`}
        >
          <span className="truncate">{subcat}</span>
        </button>
      );
    };

    return (
      <div className="space-y-1">
        <button
          type="button"
          onClick={() => handleSubcategoryClick(dept, 'ALL')}
          aria-pressed={isSelectedDept && selectedBrand === 'ALL'}
          className={`w-full flex items-center px-3 min-h-[38px] sm:min-h-[36px] text-xs font-semibold rounded-xl transition-all duration-150 text-left ${
            isSelectedDept && selectedBrand === 'ALL'
              ? `${theme.solidBg} ${theme.solidText} shadow-xs`
              : 'text-slate-700 hover:bg-white/85 hover:text-slate-950'
          }`}
        >
          <span className="truncate">All Subcategories</span>
        </button>

        {sectionedSubcategories && sectionedSubcategories.length > 0 ? (
          <div className="space-y-2.5 pt-1">
            {sectionedSubcategories.map((section) => (
              <div key={section.id} className="space-y-1">
                <div className="px-2.5 pt-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  {section.label}
                </div>
                {section.entries.map((subcat) => renderSubcatButton(subcat))}
              </div>
            ))}
          </div>
        ) : (
          subcategories.map((subcat) => renderSubcatButton(subcat))
        )}

        {isAddingHere ? (
          <form
            onSubmit={(e) => handleSubcategorySubmit(e, dept)}
            noValidate
            className="pt-1.5 space-y-1.5"
          >
            <input
              type="text"
              value={subcatDraft}
              onChange={(e) => {
                setSubcatDraft(e.target.value);
                setSubcatError('');
              }}
              placeholder="Subcategory name..."
              aria-label={`New subcategory name for ${dept}`}
              autoFocus
              className="w-full px-2.5 py-2 text-xs bg-white/95 border border-white rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                className={`flex-1 inline-flex items-center justify-center gap-1 px-2.5 min-h-[34px] text-xs font-semibold rounded-xl ${theme.solidBg} ${theme.solidHover} ${theme.solidText} transition-colors`}
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add</span>
              </button>
              <button
                type="button"
                onClick={resetSubcatForm}
                aria-label="Cancel new subcategory"
                className="px-2.5 min-h-[34px] text-xs font-medium text-slate-600 bg-white/85 hover:bg-white rounded-xl border border-white/80"
              >
                Cancel
              </button>
            </div>
            {subcatError && (
              <p role="alert" className="text-[11px] font-medium text-rose-700 px-1">
                {subcatError}
              </p>
            )}
          </form>
        ) : (
          <button
            type="button"
            onClick={() => {
              setAddingForDept(dept);
              setSubcatDraft('');
              setSubcatError('');
            }}
            className={`w-full flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold rounded-xl border border-dashed ${theme.softBorder} bg-white/55 hover:bg-white/90 ${theme.accentText} transition-colors mt-1`}
          >
            <FolderPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">New Subcategory</span>
          </button>
        )}
      </div>
    );
  };

  const renderSidebarContent = (variant: 'desktop' | 'mobile') => {
    const rowMap = variant === 'desktop' ? desktopRowRefs.current : mobileRowRefs.current;

    return (
      <div className="flex h-full flex-col ios-glass-sidebar border-r">
        {/* Brand Header */}
        <div className="flex items-center justify-between h-14 px-4 border-b border-white/60 shrink-0">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              handleAllCategoriesClick();
            }}
            className="inline-flex items-center gap-2.5 text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            <span
              className="w-7 h-7 rounded-xl bg-gradient-to-br from-indigo-500 via-fuchsia-500 to-amber-400 text-white text-xs font-extrabold flex items-center justify-center shadow-sm ring-1 ring-white/60 shrink-0"
              aria-hidden="true"
            >
              S
            </span>
            <span>StockSheet</span>
          </a>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-white/60 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-3.5 space-y-5">
          {/* Core Views */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => handleNavClick('inventory')}
              aria-current={activeView === 'inventory' ? 'page' : undefined}
              className={`w-full flex items-center gap-2.5 px-3 min-h-[42px] text-sm font-semibold rounded-2xl transition-all duration-150 whitespace-nowrap ${
                activeView === 'inventory'
                  ? 'bg-indigo-600/95 text-white shadow-sm ring-1 ring-white/30'
                  : 'text-slate-700 hover:bg-white/65 hover:text-slate-950'
              }`}
            >
              <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Order Catalog</span>
            </button>

            <button
              type="button"
              onClick={() => handleNavClick('orders')}
              aria-current={activeView === 'orders' ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2.5 px-3 min-h-[42px] text-sm font-semibold rounded-2xl transition-all duration-150 whitespace-nowrap ${
                activeView === 'orders'
                  ? 'bg-rose-600/95 text-white shadow-sm ring-1 ring-white/30'
                  : 'text-slate-700 hover:bg-white/65 hover:text-slate-950'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <ClipboardList className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Order List</span>
              </span>
              {totalOrderUnits > 0 && (
                <span
                  className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                    activeView === 'orders' ? 'text-rose-100' : 'text-rose-600'
                  }`}
                >
                  {totalOrderUnits}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNavClick('history')}
              aria-current={activeView === 'history' ? 'page' : undefined}
              className={`w-full flex items-center gap-2.5 px-3 min-h-[42px] text-sm font-semibold rounded-2xl transition-all duration-150 whitespace-nowrap ${
                activeView === 'history'
                  ? 'bg-emerald-600/95 text-white shadow-sm ring-1 ring-white/30'
                  : 'text-slate-700 hover:bg-white/65 hover:text-slate-950'
              }`}
            >
              <History className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Order History</span>
            </button>
          </div>

          {/* Categories & Subcategories Single-Open Front Dropdowns (Zero Numbers) */}
          <div className="border-t border-white/65 pt-4 space-y-2">
            <div className="px-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600">Categories</span>
              <button
                type="button"
                onClick={() => {
                  setExpandedDept(null);
                  onCloseMobile();
                  onOpenManageTabs();
                }}
                aria-label="Manage categories"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-950 bg-white/60 hover:bg-white/90 border border-white/80 rounded-lg transition-colors whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Manage</span>
              </button>
            </div>

            {/* All Categories Button */}
            <button
              type="button"
              onClick={handleAllCategoriesClick}
              aria-pressed={activeView === 'inventory' && selectedDepartment === 'ALL'}
              className={`w-full flex items-center gap-2.5 px-3 min-h-[42px] text-xs font-semibold rounded-2xl border transition-all duration-150 ${
                activeView === 'inventory' && selectedDepartment === 'ALL'
                  ? 'bg-slate-900/90 text-white border-slate-900/50 shadow-sm'
                  : 'bg-white/55 text-slate-800 border-white/75 hover:bg-white/80'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate text-left">All Categories</span>
            </button>

            {/* Category Rows */}
            <div className="space-y-1.5" role="region" aria-label="Category dropdowns">
              {departments.map((dept, index) => {
                const theme = getDepartmentTheme(dept, index);
                const isSelectedDept = activeView === 'inventory' && selectedDepartment === dept;
                const isExpanded = expandedDept === dept;
                const anotherIsExpandedOnMobile = variant === 'mobile' && expandedDept !== null && !isExpanded;

                return (
                  <div
                    key={dept}
                    ref={(el) => {
                      if (el) rowMap.set(dept, el);
                      else rowMap.delete(dept);
                    }}
                    className={`relative rounded-2xl border transition-all duration-150 ios-glass-surface-btn ${
                      isExpanded
                        ? variant === 'mobile'
                          ? `z-30 ${theme.softBg} ${theme.softBorder} ring-2 ring-white/95 shadow-xl`
                          : `${theme.softBg} ${theme.softBorder} ring-2 ring-white/90 shadow-md`
                        : isSelectedDept
                          ? `${theme.softBg} ${theme.softBorder}`
                          : 'bg-white/50 border-white/75 hover:bg-white/75'
                    } ${anotherIsExpandedOnMobile ? 'opacity-60' : ''}`}
                  >
                    <div className="flex items-center">
                      <button
                        type="button"
                        data-glass="plain"
                        onClick={() => handleCategoryButtonClick(dept)}
                        aria-expanded={isExpanded}
                        aria-haspopup="menu"
                        className={`flex-1 min-w-0 flex items-center gap-2.5 pl-3 pr-1 min-h-[44px] sm:min-h-[40px] text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 ${theme.focusRing} ${
                          isSelectedDept || isExpanded ? theme.softText : 'text-slate-800'
                        }`}
                      >
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/80 ${theme.swatchBg}`}
                          aria-hidden="true"
                        />
                        <span className="truncate text-left">{dept}</span>
                      </button>

                      <button
                        type="button"
                        data-glass="plain"
                        onClick={() => handleToggleChevron(dept)}
                        aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${dept} subcategories`}
                        aria-expanded={isExpanded}
                        className={`min-w-[40px] min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center rounded-r-2xl transition-colors focus-visible:outline-none focus-visible:ring-2 ${theme.focusRing} ${
                          isSelectedDept || isExpanded
                            ? `${theme.accentText} hover:bg-white/40`
                            : 'text-slate-500 hover:text-slate-800 hover:bg-white/50'
                        }`}
                      >
                        {variant === 'desktop' ? (
                          <ChevronRight
                            className={`w-4 h-4 transition-transform duration-200 ${
                              isExpanded ? 'translate-x-0.5 scale-110' : ''
                            }`}
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            className={`w-4 h-4 transition-transform duration-200 ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </div>

                    {/* Mobile Drawer Elevated In-Front Subcategory Dropdown */}
                    {variant === 'mobile' && isExpanded && (
                      <div className="px-2.5 pb-2.5 pt-2 border-t border-white/80 bg-white/80 backdrop-blur-xl">
                        {renderSubcategoryMenuBody(dept, index)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </nav>

        {/* Bottom Utility Actions */}
        <div className="p-3 border-t border-white/60 space-y-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setExpandedDept(null);
              onCloseMobile();
              onOpenTeam();
            }}
            className="w-full flex items-center justify-between gap-2 px-3 min-h-[40px] text-xs font-semibold text-indigo-900 bg-indigo-100/70 hover:bg-indigo-100/95 border border-white/80 rounded-2xl transition-colors whitespace-nowrap shadow-xs"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Users className="w-3.5 h-3.5 shrink-0 text-indigo-600" aria-hidden="true" />
              <span className="truncate">Store Team</span>
            </span>
            {teamCount > 0 && (
              <span className="font-mono text-[11px] font-bold text-indigo-700 shrink-0">
                {teamCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setExpandedDept(null);
              onCloseMobile();
              onExportWorkbook();
            }}
            className="w-full flex items-center justify-center gap-2 px-3 min-h-[40px] text-xs font-semibold text-emerald-900 bg-emerald-100/70 hover:bg-emerald-100/95 border border-white/80 rounded-2xl transition-colors whitespace-nowrap shadow-xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Export Excel (.xlsx)</span>
          </button>

          {isStoreOwner && (
            <button
              type="button"
              onClick={() => {
                setExpandedDept(null);
                onCloseMobile();
                onRequestReset();
              }}
              className="w-full flex items-center justify-center gap-2 px-3 min-h-[38px] text-xs font-medium text-slate-600 hover:text-slate-950 hover:bg-white/60 rounded-2xl transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Reset to Original Sheet</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const expandedIndex = expandedDept ? departments.indexOf(expandedDept) : -1;
  const expandedTheme = expandedDept && expandedIndex >= 0 ? getDepartmentTheme(expandedDept, expandedIndex) : null;

  return (
    <>
      <aside
        ref={desktopSidebarRef}
        className="hidden lg:block w-[264px] shrink-0 h-screen sticky top-0 z-30"
      >
        {renderSidebarContent('desktop')}
      </aside>

      {/* Desktop Front-Layer Liquid Glass Floating Dropdown Popover */}
      {!mobileOpen && expandedDept && expandedTheme && popoverPos && (
        <div
          ref={desktopPopoverRef}
          role="dialog"
          aria-label={`${expandedDept} subcategories`}
          style={{
            top: `${popoverPos.top}px`,
            left: `${popoverPos.left}px`,
            maxHeight: `${popoverPos.maxHeight}px`,
          }}
          className="hidden lg:flex fixed z-50 w-[272px] flex-col ios-glass-modal rounded-3xl overflow-hidden shadow-[0_24px_60px_-12px_rgba(15,23,42,0.28)] ring-1 ring-white/90"
        >
          <div
            className={`px-3.5 py-2.5 border-b border-white/75 flex items-center justify-between gap-2 shrink-0 ${expandedTheme.softBg}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/85 ${expandedTheme.swatchBg}`}
                aria-hidden="true"
              />
              <span className={`text-xs font-bold truncate ${expandedTheme.softText}`}>
                {expandedDept}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setExpandedDept(null);
                resetSubcatForm();
              }}
              aria-label={`Close ${expandedDept} dropdown`}
              className="w-7 h-7 inline-flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-950 hover:bg-white/70 transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="p-2.5 overflow-y-auto flex-1">
            {renderSubcategoryMenuBody(expandedDept, expandedIndex)}
          </div>
        </div>
      )}

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-sm"
            onClick={() => {
              setExpandedDept(null);
              resetSubcatForm();
              onCloseMobile();
            }}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-[304px] max-w-[86vw] h-full shadow-2xl">
            {renderSidebarContent('mobile')}
          </aside>
        </div>
      )}
    </>
  );
}
