import {
  ChevronDown,
  Minus,
  Pencil,
  Plus,
  PlusCircle,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getHookahSubgroupForItem,
  HOOKAH_SUBCATEGORY_NAMES,
  stripHookahSubgroupPrefix,
} from '../data/hookahFlavorSeed';
import type { InventoryItem } from '../types/inventory';
import { getDepartmentTheme } from '../utils/departmentTheme';
import { matchesInventorySearch, parseNonNegativeInt } from '../utils/inventory';
import { groupSubcategoriesBySection } from '../utils/subcategorySections';

interface OrderCatalogGridProps {
  items: InventoryItem[];
  departments?: string[];
  customSubcategories?: Record<string, string[]>;
  selectedDepartment: string;
  selectedBrand: string;
  searchQuery?: string;
  showOnlyOrdered?: boolean;
  onUpdateOrderQty: (id: string, qty: number) => void;
  onEditItem: (item: InventoryItem) => void;
  onDeleteItem: (item: InventoryItem) => void;
  onQuickAddInGroup: (department: string, brand: string) => void;
  onResetFilters: () => void;
}

interface SubcategoryGroup {
  key: string;
  department: string;
  brand: string;
  items: InventoryItem[];
}

interface CategoryGroup {
  department: string;
  subcategories: SubcategoryGroup[];
}

export function OrderCatalogGrid({
  items,
  departments = [],
  customSubcategories = {},
  selectedDepartment,
  selectedBrand,
  searchQuery = '',
  showOnlyOrdered = false,
  onUpdateOrderQty,
  onEditItem,
  onDeleteItem,
  onQuickAddInGroup,
  onResetFilters,
}: OrderCatalogGridProps) {
  const isSearching = searchQuery.trim().length > 0;

  // Group items hierarchically: Category -> Subcategory -> Items,
  // also preserving newly added empty categories and empty custom subcategories
  const categoryGroups = useMemo<CategoryGroup[]>(() => {
    const deptMap = new Map<string, Map<string, SubcategoryGroup>>();

    const ensureDept = (dept: string) => {
      let subMap = deptMap.get(dept);
      if (!subMap) {
        subMap = new Map<string, SubcategoryGroup>();
        deptMap.set(dept, subMap);
      }
      return subMap;
    };

    const ensureSub = (dept: string, brand: string) => {
      const subMap = ensureDept(dept);
      const key = `${dept}:::${brand}`;
      let group = subMap.get(key);
      if (!group) {
        group = {
          key,
          department: dept,
          brand,
          items: [],
        };
        subMap.set(key, group);
      }
      return group;
    };

    // Preserve department order when not filtering by search or ordered-only
    if (!isSearching && !showOnlyOrdered) {
      const targetDepts =
        selectedDepartment === 'ALL'
          ? departments
          : departments.includes(selectedDepartment)
            ? [selectedDepartment]
            : [selectedDepartment];

      for (const dept of targetDepts) {
        if (!dept) continue;
        ensureDept(dept);
      }
    }

    for (const item of items) {
      const group = ensureSub(item.department, item.brand);
      group.items.push(item);
    }

    // Keep newly added empty custom subcategories visible in their category
    if (!isSearching && !showOnlyOrdered) {
      const targetDepts =
        selectedDepartment === 'ALL' ? Array.from(deptMap.keys()) : [selectedDepartment];

      for (const dept of targetDepts) {
        const customSubs = customSubcategories[dept] ?? [];
        for (const sub of customSubs) {
          if (selectedBrand === 'ALL' || selectedBrand === sub) {
            ensureSub(dept, sub);
          }
        }
      }
    }

    return Array.from(deptMap.entries()).map(([department, subMap]) => ({
      department,
      subcategories: Array.from(subMap.values()),
    }));
  }, [items, departments, customSubcategories, selectedDepartment, selectedBrand, isSearching, showOnlyOrdered]);

  // Strict single-open state:
  // Only ONE category list open at a time, and only ONE subcategory product panel open in front at a time
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const [openSubcategoryKey, setOpenSubcategoryKey] = useState<string | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string>('ALL');
  const [overlaySearchOpen, setOverlaySearchOpen] = useState(false);
  const [overlaySearchQuery, setOverlaySearchQuery] = useState('');
  const [activeHookahSubgroup, setActiveHookahSubgroup] = useState<string>(
    HOOKAH_SUBCATEGORY_NAMES[0]
  );
  const prevDepartmentRef = useRef<string>(selectedDepartment);
  const prevBrandRef = useRef<string>(selectedBrand);
  const prevSearchQueryRef = useRef<string>(searchQuery);
  const frontBodyRef = useRef<HTMLDivElement>(null);
  const overlaySearchInputRef = useRef<HTMLInputElement>(null);

  // Sync open category & subcategory cleanly without auto-expanding the first subcategory by default
  useEffect(() => {
    const departmentChanged = prevDepartmentRef.current !== selectedDepartment;
    const brandChanged = prevBrandRef.current !== selectedBrand;
    const searchChanged = prevSearchQueryRef.current !== searchQuery;
    prevDepartmentRef.current = selectedDepartment;
    prevBrandRef.current = selectedBrand;
    prevSearchQueryRef.current = searchQuery;
    if (departmentChanged) {
      setSelectedSectionId('ALL');
    }

    if (categoryGroups.length === 0) {
      setOpenCategory(null);
      setOpenSubcategoryKey(null);
      return;
    }

    const firstCat = categoryGroups[0];

    if (isSearching) {
      setOpenCategory(firstCat.department);
      if (searchChanged) {
        setOpenSubcategoryKey(null);
      }
      return;
    }

    if (selectedDepartment !== 'ALL') {
      const targetCat =
        categoryGroups.find((c) => c.department === selectedDepartment) ?? firstCat;
      setOpenCategory(targetCat.department);

      if (selectedBrand !== 'ALL' && (brandChanged || departmentChanged)) {
        const targetSub = targetCat.subcategories.find((s) => s.brand === selectedBrand);
        setOpenSubcategoryKey(targetSub ? targetSub.key : null);
      } else if (departmentChanged) {
        setOpenSubcategoryKey(null);
      } else {
        setOpenSubcategoryKey((prev) =>
          prev && targetCat.subcategories.some((s) => s.key === prev) ? prev : null
        );
      }
      return;
    }

    if (departmentChanged) {
      setOpenCategory(null);
      setOpenSubcategoryKey(null);
      return;
    }

    setOpenCategory((prev) =>
      prev && categoryGroups.some((c) => c.department === prev) ? prev : null
    );
    setOpenSubcategoryKey((prev) => {
      const allSubs = categoryGroups.flatMap((c) => c.subcategories);
      return prev && allSubs.some((s) => s.key === prev) ? prev : null;
    });
  }, [categoryGroups, selectedDepartment, selectedBrand, isSearching, searchQuery]);

  // Close the front product overlay cleanly on Escape (close card search first if open)
  useEffect(() => {
    if (!openSubcategoryKey) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (overlaySearchOpen) {
          setOverlaySearchQuery('');
          setOverlaySearchOpen(false);
        } else {
          setOpenSubcategoryKey(null);
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [openSubcategoryKey, overlaySearchOpen]);

  // Always start scrolled at the top and reset card search when opening/changing subcategory
  useEffect(() => {
    setOverlaySearchOpen(false);
    setOverlaySearchQuery('');
    setActiveHookahSubgroup(HOOKAH_SUBCATEGORY_NAMES[0]);
    if (openSubcategoryKey && frontBodyRef.current) {
      frontBodyRef.current.scrollTop = 0;
    }
  }, [openSubcategoryKey]);

  // Auto-focus the search input when toggled open inside the card
  useEffect(() => {
    if (overlaySearchOpen) {
      overlaySearchInputRef.current?.focus();
    }
  }, [overlaySearchOpen]);

  const activeSubcategoryGroup = useMemo<SubcategoryGroup | null>(() => {
    if (!openSubcategoryKey) return null;
    for (const cat of categoryGroups) {
      const match = cat.subcategories.find((s) => s.key === openSubcategoryKey);
      if (match) return match;
    }
    return null;
  }, [categoryGroups, openSubcategoryKey]);

  const handleToggleCategory = (department: string) => {
    setOpenCategory((prev) => {
      setOpenSubcategoryKey(null);
      if (prev === department) {
        return null;
      }
      // Opening a new category closes the previous one and keeps subcategories collapsed until clicked
      return department;
    });
  };

  const handleToggleSubcategory = (subKey: string) => {
    setOpenSubcategoryKey((prev) => (prev === subKey ? null : subKey));
  };

  const isEmptySingleDepartment =
    selectedDepartment !== 'ALL' &&
    categoryGroups.length === 1 &&
    categoryGroups[0].subcategories.length === 0;

  if (categoryGroups.length === 0 || isEmptySingleDepartment) {
    const emptyDept = selectedDepartment !== 'ALL' ? selectedDepartment : null;
    const emptyBrand = selectedBrand !== 'ALL' ? selectedBrand : null;

    return (
      <div className="ios-glass-panel rounded-3xl border py-14 px-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-indigo-100/80 text-indigo-600 flex items-center justify-center mx-auto mb-3 ring-1 ring-white/80">
          <ShoppingBag className="w-5 h-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-bold text-slate-900">
          {isSearching
            ? `No products matched "${searchQuery.trim()}"`
            : emptyBrand
              ? `No items in "${emptyBrand}" yet`
              : emptyDept && !showOnlyOrdered
                ? `No items in "${emptyDept}" yet`
                : 'No items match your current filter'}
        </p>
        <p className="mt-1 text-xs text-slate-600 max-w-sm mx-auto">
          {isSearching
            ? showOnlyOrdered
              ? 'You are currently filtering by In Order List. Tap Clear Filters to search all catalog products.'
              : 'Try a different product name, brand, or flavor keyword.'
            : emptyBrand && emptyDept
              ? 'Add your first item to this subcategory or switch back to all subcategories.'
              : emptyDept && !showOnlyOrdered
                ? 'Add your first product or create a subcategory from the sidebar.'
                : 'Try clearing your search text or choosing another category.'}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {emptyDept && !isSearching && !showOnlyOrdered && (
            <button
              type="button"
              onClick={() => onQuickAddInGroup(emptyDept, emptyBrand ?? '')}
              className="inline-flex items-center gap-1.5 px-4 min-h-[42px] text-xs font-semibold text-white bg-indigo-600/95 rounded-2xl hover:bg-indigo-700 shadow-sm transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{emptyBrand ? `Add Item to ${emptyBrand}` : `Add Item to ${emptyDept}`}</span>
            </button>
          )}
          {(isSearching || showOnlyOrdered || emptyBrand) && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center px-4 min-h-[42px] text-xs font-semibold text-slate-700 bg-white/75 hover:bg-white border border-white/85 rounded-2xl transition-colors"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>
    );
  }

  const renderProductCard = (
    item: InventoryItem,
    theme: ReturnType<typeof getDepartmentTheme>,
    inFrontPanel: boolean,
    activeSubgroupLabel?: string
  ) => {
    const isOrdering = item.orderQty > 0;
    const displayFlavor = activeSubgroupLabel
      ? stripHookahSubgroupPrefix(item.flavor, activeSubgroupLabel)
      : item.flavor;
    const showNote =
      Boolean(item.notes) &&
      (!activeSubgroupLabel ||
        item.notes!.trim().toLowerCase() !== activeSubgroupLabel.toLowerCase());
    return (
      <div
        key={item.id}
        className={`rounded-2xl transition-all duration-150 flex flex-col justify-between p-3.5 gap-3 ${
          isOrdering
            ? `border ${theme.activeCardBg} ${theme.activeCardBorder} shadow-sm ring-1 ring-inset ring-white/80`
            : inFrontPanel
              ? 'bg-white border border-slate-200/85 shadow-xs hover:shadow-sm hover:border-slate-300/85'
              : 'ios-glass-card'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          {/* Primary Tap-to-Order Item Button */}
          <button
            type="button"
            data-glass="plain"
            onClick={() => onUpdateOrderQty(item.id, item.orderQty + 1)}
            aria-label={`Order ${item.fullName} (currently ${item.orderQty})`}
            className={`flex-1 min-w-0 text-left rounded-xl -m-1 p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 ${theme.focusRing}`}
          >
            <div className="text-sm font-semibold text-slate-900 leading-snug break-words">
              {displayFlavor}
            </div>
            {showNote && (
              <div className="mt-0.5 text-xs text-slate-600 truncate">{item.notes}</div>
            )}
          </button>

          {/* Edit & Delete Icon Controls */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onEditItem(item)}
              aria-label={`Edit ${item.fullName}`}
              className="w-9 h-9 sm:w-7 sm:h-7 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-950 hover:bg-slate-100/80 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteItem(item)}
              aria-label={`Delete ${item.fullName}`}
              className="w-9 h-9 sm:w-7 sm:h-7 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-700 hover:bg-rose-50/80 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Bottom Interactive Order Action Bar */}
        {isOrdering ? (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/60">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onUpdateOrderQty(item.id, Math.max(0, item.orderQty - 1))}
                aria-label={`Decrease order quantity for ${item.fullName}`}
                className="w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-xl bg-white border border-slate-200/90 text-slate-700 hover:bg-slate-50 shadow-xs active:scale-95 transition-transform"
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
                className={`w-14 h-10 sm:w-12 sm:h-8 text-center font-mono text-sm sm:text-xs font-bold tabular-nums rounded-xl border bg-white ${theme.activeCardBorder} text-slate-900 focus:outline-none focus:ring-2 ${theme.focusRing}`}
              />

              <button
                type="button"
                onClick={() => onUpdateOrderQty(item.id, item.orderQty + 1)}
                aria-label={`Increase order quantity for ${item.fullName}`}
                className={`w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-xl ${theme.solidBg} ${theme.solidHover} ${theme.solidText} shadow-xs active:scale-95 transition-transform`}
              >
                <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => onUpdateOrderQty(item.id, item.orderQty + 5)}
              aria-label={`Add 5 more of ${item.fullName}`}
              className={`px-2.5 h-10 sm:h-8 text-xs font-mono font-bold tabular-nums rounded-xl bg-white border border-slate-200/90 ${theme.accentText} hover:bg-slate-50 shadow-xs active:scale-95 transition-transform whitespace-nowrap`}
            >
              +5
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => onUpdateOrderQty(item.id, 1)}
              aria-label={`Add ${item.fullName} to order`}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[34px] px-3 text-xs font-semibold rounded-xl border ${theme.softBg} ${theme.softText} ${theme.softBorder} ${theme.softHover} active:scale-[0.98] transition-all whitespace-nowrap`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Order</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateOrderQty(item.id, 5)}
              aria-label={`Order 5 of ${item.fullName}`}
              className="min-h-[42px] sm:min-h-[34px] px-3 text-xs font-mono font-semibold tabular-nums rounded-xl border border-slate-200/85 bg-slate-50/90 text-slate-700 hover:bg-slate-100 hover:text-slate-950 active:scale-[0.98] transition-all whitespace-nowrap"
            >
              +5
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderSubcategoryRow = (group: SubcategoryGroup) => {
    const theme = getDepartmentTheme(group.department);
    const isSubOpen = openSubcategoryKey === group.key;

    return (
      <section
        key={group.key}
        aria-label={`${group.brand} in ${group.department}`}
        className={`relative rounded-2xl border transition-all duration-200 ios-glass-surface-btn ${
          isSubOpen
            ? `bg-white/80 ${theme.softBorder}`
            : 'bg-white/52 hover:bg-white/70 border-white/75'
        }`}
      >
        {/* Single-Open Subcategory Trigger Row (Opens Products in Front Layer) */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <button
            type="button"
            data-glass="plain"
            onClick={() => handleToggleSubcategory(group.key)}
            aria-expanded={isSubOpen}
            aria-haspopup="dialog"
            className="flex-1 min-w-0 flex items-center gap-2.5 text-left py-0.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <ChevronDown
              className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                isSubOpen ? `rotate-180 ${theme.accentText}` : 'text-slate-500'
              }`}
              aria-hidden="true"
            />
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/80 ${theme.swatchBg}`}
              aria-hidden="true"
            />
            <h2 className="text-sm font-bold text-slate-900 truncate">{group.brand}</h2>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickAddInGroup(group.department, group.brand);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-white/80 backdrop-blur-md ${theme.softBg} ${theme.softText} ${theme.softHover} shadow-xs transition-colors whitespace-nowrap shrink-0`}
            aria-label={`Add item to ${group.brand}`}
          >
            <PlusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Add Item</span>
          </button>
        </div>

        {/* While actively searching, keep live search results visible inline without covering the search input */}
        {isSearching && (
          <div className="px-3.5 pb-3.5 pt-1 border-t border-white/70">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 pt-2.5">
              {group.items.map((item) => renderProductCard(item, theme, false))}
            </div>
          </div>
        )}
      </section>
    );
  };

  const renderFrontProductOverlay = () => {
    if (!activeSubcategoryGroup) return null;
    const theme = getDepartmentTheme(activeSubcategoryGroup.department);
    const isBodyOilsTab =
      activeSubcategoryGroup.department.toLowerCase().includes('body oil') ||
      activeSubcategoryGroup.brand.toLowerCase().includes('body oil');
    const isHookahFlavorGroup =
      activeSubcategoryGroup.brand.trim().toLowerCase().includes('hookah flavor') ||
      activeSubcategoryGroup.items.some((item) => getHookahSubgroupForItem(item) !== null);

    const hookahBuckets = new Map<string, InventoryItem[]>();
    if (isHookahFlavorGroup) {
      for (const name of HOOKAH_SUBCATEGORY_NAMES) {
        hookahBuckets.set(name, []);
      }
      const otherHookahItems: InventoryItem[] = [];
      for (const item of activeSubcategoryGroup.items) {
        const sub = getHookahSubgroupForItem(item);
        if (sub && hookahBuckets.has(sub)) {
          hookahBuckets.get(sub)!.push(item);
        } else {
          otherHookahItems.push(item);
        }
      }
      if (otherHookahItems.length > 0) {
        hookahBuckets.set('Other', otherHookahItems);
      }
    }

    const hookahTabs = isHookahFlavorGroup ? Array.from(hookahBuckets.keys()) : [];
    const effectiveHookahTab =
      isHookahFlavorGroup && hookahTabs.length > 0
        ? hookahTabs.includes(activeHookahSubgroup)
          ? activeHookahSubgroup
          : hookahTabs[0]
        : null;

    const visibleHookahSectionNames =
      isHookahFlavorGroup && effectiveHookahTab !== null ? [effectiveHookahTab] : [];

    const baseOverlayItems =
      effectiveHookahTab !== null
        ? (hookahBuckets.get(effectiveHookahTab) ?? [])
        : activeSubcategoryGroup.items;

    const trimmedOverlaySearch = isBodyOilsTab ? overlaySearchQuery.trim() : '';
    const filteredOverlayItems = trimmedOverlaySearch
      ? baseOverlayItems.filter((item) => matchesInventorySearch(item, trimmedOverlaySearch))
      : baseOverlayItems;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${activeSubcategoryGroup.brand} products`}
        onClick={() => setOpenSubcategoryKey(null)}
        className="fixed inset-0 z-[45] flex items-start sm:items-center justify-center pt-[max(0.75rem,env(safe-area-inset-top))] px-2.5 pb-3 sm:p-6 bg-slate-900/30 backdrop-blur-[3px]"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="glass-sheet-enter w-full sm:max-w-4xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[85dvh] min-h-[58dvh] sm:min-h-[460px] flex flex-col rounded-3xl bg-white/95 backdrop-blur-2xl border border-white ring-1 ring-slate-200/80 shadow-[0_28px_70px_-14px_rgba(15,23,42,0.28)] overflow-hidden"
        >
          {/* Front-Layer Subcategory Header */}
          <div
            className={`px-4 sm:px-5 py-3.5 border-b border-slate-200/75 flex flex-col gap-2.5 shrink-0 ${theme.softBg}`}
          >
            <div className="flex items-center justify-between gap-2 sm:gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-3 h-3 rounded-full shrink-0 ring-2 ring-white ${theme.swatchBg}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-950 truncate leading-tight">
                    {activeSubcategoryGroup.brand}
                  </h2>
                  <p className={`text-[11px] font-semibold truncate ${theme.accentText}`}>
                    {activeSubcategoryGroup.department}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {isBodyOilsTab && (
                  <button
                    type="button"
                    onClick={() => {
                      if (overlaySearchOpen) {
                        setOverlaySearchQuery('');
                        setOverlaySearchOpen(false);
                      } else {
                        setOverlaySearchOpen(true);
                      }
                    }}
                    aria-label={`Search inside ${activeSubcategoryGroup.brand}`}
                    aria-expanded={overlaySearchOpen}
                    title={`Search ${activeSubcategoryGroup.brand}`}
                    className={`w-9 h-9 inline-flex items-center justify-center rounded-xl border shadow-xs transition-colors ${
                      overlaySearchOpen
                        ? `${theme.solidBg} ${theme.solidText} border-transparent`
                        : 'bg-white/85 hover:bg-white text-slate-700 hover:text-slate-950 border-white/85'
                    }`}
                  >
                    <Search className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onQuickAddInGroup(activeSubcategoryGroup.department, activeSubcategoryGroup.brand)
                  }
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold rounded-xl border border-white/85 bg-white/85 hover:bg-white ${theme.softText} shadow-xs transition-colors whitespace-nowrap`}
                  aria-label={`Add item to ${activeSubcategoryGroup.brand}`}
                >
                  <PlusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Add Item</span>
                </button>

                <button
                  type="button"
                  onClick={() => setOpenSubcategoryKey(null)}
                  aria-label={`Close ${activeSubcategoryGroup.brand} products`}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-xl bg-white/85 hover:bg-white text-slate-700 hover:text-slate-950 border border-white/85 shadow-xs transition-colors"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {isHookahFlavorGroup && activeSubcategoryGroup.items.length > 0 && (
              <div
                role="tablist"
                aria-label="Hookah flavor brand and size sections"
                className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-white/70 backdrop-blur-xl border border-white/90 rounded-2xl shadow-xs"
              >
                {hookahTabs.map((tabName) => {
                  const tabItems = hookahBuckets.get(tabName) ?? [];
                  const isActiveTab = effectiveHookahTab === tabName;
                  const orderedCount = tabItems.reduce((sum, i) => sum + (i.orderQty > 0 ? 1 : 0), 0);
                  return (
                    <button
                      key={tabName}
                      type="button"
                      role="tab"
                      data-glass={isActiveTab ? undefined : 'plain'}
                      aria-selected={isActiveTab}
                      onClick={() => {
                        setActiveHookahSubgroup(tabName);
                        if (frontBodyRef.current) {
                          frontBodyRef.current.scrollTop = 0;
                        }
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 px-2.5 min-h-[36px] sm:min-h-[34px] text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                        isActiveTab
                          ? `${theme.solidBg} ${theme.solidText} shadow-xs`
                          : 'text-slate-700 hover:text-slate-950 hover:bg-white/70'
                      }`}
                    >
                      <span className="truncate">{tabName}</span>
                      {orderedCount > 0 && (
                        <span
                          className={`text-[10px] font-mono font-bold tabular-nums px-1.5 py-0.5 rounded-md shrink-0 ${
                            isActiveTab
                              ? 'bg-white/25 text-white'
                              : `${theme.softBg} ${theme.accentText}`
                          }`}
                        >
                          {orderedCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {isBodyOilsTab && overlaySearchOpen && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  overlaySearchInputRef.current?.blur();
                  if (frontBodyRef.current) {
                    frontBodyRef.current.scrollTop = 0;
                  }
                }}
                className="relative"
              >
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={overlaySearchInputRef}
                  type="search"
                  enterKeyHint="search"
                  value={overlaySearchQuery}
                  onChange={(e) => {
                    setOverlaySearchQuery(e.target.value);
                    if (frontBodyRef.current) {
                      frontBodyRef.current.scrollTop = 0;
                    }
                  }}
                  placeholder={`Search in ${activeSubcategoryGroup.brand}...`}
                  aria-label={`Filter items in ${activeSubcategoryGroup.brand}`}
                  className={`w-full pl-9 pr-9 h-11 sm:h-9 text-base sm:text-xs rounded-xl bg-white/95 border border-white text-slate-900 placeholder:text-slate-400 shadow-xs focus:outline-none focus:ring-2 ${theme.focusRing}`}
                />
                {overlaySearchQuery && (
                  <button
                    type="button"
                    data-glass="plain"
                    onClick={() => {
                      setOverlaySearchQuery('');
                      overlaySearchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    className="w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg absolute right-1 top-1/2 -translate-y-1/2"
                  >
                    <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                  </button>
                )}
              </form>
            )}
          </div>

          {/* Front-Layer Scrollable Product Cards Grid */}
          <div
            ref={frontBodyRef}
            className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 bg-slate-50/60"
          >
            {activeSubcategoryGroup.items.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <div className="w-11 h-11 rounded-2xl bg-indigo-100/80 text-indigo-600 flex items-center justify-center mx-auto mb-3 ring-1 ring-white/80">
                  <ShoppingBag className="w-5 h-5" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-slate-900">
                  No items in "{activeSubcategoryGroup.brand}" yet
                </p>
                <p className="mt-1 text-xs text-slate-600 max-w-xs mx-auto">
                  Tap Add Item to add your first flavor or product into this subcategory.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onQuickAddInGroup(
                      activeSubcategoryGroup.department,
                      activeSubcategoryGroup.brand
                    )
                  }
                  className="mt-4 inline-flex items-center gap-1.5 px-4 min-h-[40px] text-xs font-semibold text-white bg-indigo-600/95 rounded-2xl hover:bg-indigo-700 shadow-sm transition-colors"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add First Item</span>
                </button>
              </div>
            ) : filteredOverlayItems.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <p className="text-sm font-bold text-slate-900">
                  {trimmedOverlaySearch
                    ? `No matching items for "${overlaySearchQuery.trim()}"`
                    : `No items in "${effectiveHookahTab ?? activeSubcategoryGroup.brand}" yet`}
                </p>
                <p className="mt-1 text-xs text-slate-600 max-w-xs mx-auto">
                  {trimmedOverlaySearch
                    ? `Try another keyword or clear the search to see all items in ${activeSubcategoryGroup.brand}.`
                    : 'Tap Add Item to add flavors into this subcategory.'}
                </p>
                {trimmedOverlaySearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setOverlaySearchQuery('');
                      overlaySearchInputRef.current?.focus();
                    }}
                    className="mt-4 inline-flex items-center px-4 min-h-[38px] text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl shadow-xs transition-colors"
                  >
                    Clear Search
                  </button>
                )}
              </div>
            ) : isHookahFlavorGroup && visibleHookahSectionNames.length > 0 ? (
              <div className="space-y-5">
                {visibleHookahSectionNames.map((sectionName) => {
                  const rawItems = hookahBuckets.get(sectionName) ?? [];
                  const sectionItems = [...rawItems].sort((a, b) => {
                    const aLabel =
                      sectionName !== 'Other'
                        ? stripHookahSubgroupPrefix(a.flavor || a.fullName, sectionName)
                        : a.flavor || a.fullName;
                    const bLabel =
                      sectionName !== 'Other'
                        ? stripHookahSubgroupPrefix(b.flavor || b.fullName, sectionName)
                        : b.flavor || b.fullName;
                    return aLabel.localeCompare(bLabel, undefined, {
                      numeric: true,
                      sensitivity: 'base',
                    });
                  });
                  return (
                    <div key={sectionName} className="space-y-2.5">
                      <div
                        className={`flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl border border-white/80 backdrop-blur-md ${theme.softBg} ${theme.softText}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${theme.swatchBg}`}
                            aria-hidden="true"
                          />
                          <h3 className="text-xs font-extrabold uppercase tracking-wider truncate">
                            {sectionName}
                          </h3>
                        </div>
                        <span className="text-[11px] font-mono font-bold tabular-nums opacity-75 shrink-0">
                          {sectionItems.length}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {sectionItems.map((item) =>
                          renderProductCard(
                            item,
                            theme,
                            true,
                            sectionName !== 'Other' ? sectionName : undefined
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredOverlayItems.map((item) => renderProductCard(item, theme, true))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderSubcategoryListForCategory = (
    cat: CategoryGroup,
    showSectionTabs: boolean
  ) => {
    const theme = getDepartmentTheme(cat.department);
    const sections = groupSubcategoriesBySection(
      cat.department,
      cat.subcategories,
      (g) => g.brand,
      (g) => g.items
    );

    if (!sections || sections.length === 0) {
      return (
        <div className="space-y-2.5">
          {cat.subcategories.map((group) => renderSubcategoryRow(group))}
        </div>
      );
    }

    const activeSectionId =
      showSectionTabs &&
      selectedSectionId !== 'ALL' &&
      sections.some((s) => s.id === selectedSectionId)
        ? selectedSectionId
        : 'ALL';

    const visibleSections =
      activeSectionId === 'ALL'
        ? sections
        : sections.filter((s) => s.id === activeSectionId);

    return (
      <div className="space-y-4">
        {showSectionTabs && sections.length > 1 && (
          <div
            role="tablist"
            aria-label={`${cat.department} sections`}
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-white/55 backdrop-blur-xl border border-white/85 rounded-2xl shadow-xs"
          >
            <button
              type="button"
              role="tab"
              data-glass={activeSectionId === 'ALL' ? undefined : 'plain'}
              aria-selected={activeSectionId === 'ALL'}
              onClick={() => setSelectedSectionId('ALL')}
              className={`px-3.5 min-h-[34px] sm:min-h-[32px] text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                activeSectionId === 'ALL'
                  ? `${theme.solidBg} ${theme.solidText} shadow-xs`
                  : 'text-slate-700 hover:text-slate-950 hover:bg-white/60'
              }`}
            >
              All Sections
            </button>
            {sections.map((section) => {
              const isSelected = activeSectionId === section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  role="tab"
                  data-glass={isSelected ? undefined : 'plain'}
                  aria-selected={isSelected}
                  onClick={() => setSelectedSectionId(section.id)}
                  className={`px-3.5 min-h-[34px] sm:min-h-[32px] text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                    isSelected
                      ? `${theme.solidBg} ${theme.solidText} shadow-xs`
                      : 'text-slate-700 hover:text-slate-950 hover:bg-white/60'
                  }`}
                >
                  {section.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="space-y-5">
          {visibleSections.map((section) => (
            <div key={section.id} className="space-y-2.5">
              <div
                className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl border border-white/80 backdrop-blur-md ${theme.softBg} ${theme.softText}`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${theme.swatchBg}`}
                  aria-hidden="true"
                />
                <h3 className="text-xs font-extrabold uppercase tracking-wider">
                  {section.label}
                </h3>
              </div>
              <div className="space-y-2.5">
                {section.entries.map((group) => renderSubcategoryRow(group))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  // When viewing a specific category (and not running a global search),
  // render its subcategories directly as single-open dropdown triggers
  if (!isSearching && selectedDepartment !== 'ALL' && categoryGroups.length === 1) {
    return (
      <>
        {renderSubcategoryListForCategory(categoryGroups[0], true)}
        {renderFrontProductOverlay()}
      </>
    );
  }

  // When viewing All Categories OR searching across all products, render each matching Category
  // with its Subcategories (all matching categories stay expanded automatically while searching)
  return (
    <>
      {isSearching && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-white/65 border border-white/85 backdrop-blur-md text-xs text-slate-700">
          <span className="font-semibold">
            Showing <span className="font-mono font-bold text-slate-950">{items.length}</span>{' '}
            {items.length === 1 ? 'product' : 'products'} across{' '}
            <span className="font-mono font-bold text-slate-950">{categoryGroups.length}</span>{' '}
            {categoryGroups.length === 1 ? 'category' : 'categories'}
          </span>
          <button
            type="button"
            onClick={onResetFilters}
            className="text-indigo-700 hover:text-indigo-900 font-semibold whitespace-nowrap"
          >
            Clear
          </button>
        </div>
      )}
      <div className="space-y-3">
        {categoryGroups.map((cat) => {
          const theme = getDepartmentTheme(cat.department);
          const isCatOpen = isSearching || openCategory === cat.department;

          return (
            <div
              key={cat.department}
              className={`relative rounded-3xl border transition-all duration-200 ios-glass-surface-btn ${
                isCatOpen
                  ? `bg-white/65 ${theme.softBorder}`
                  : 'bg-white/48 hover:bg-white/68 border-white/75'
              }`}
            >
              <button
                type="button"
                data-glass="plain"
                onClick={() => handleToggleCategory(cat.department)}
                aria-expanded={isCatOpen}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-3 h-3 rounded-full shrink-0 ring-2 ring-white ${theme.swatchBg}`}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-bold text-slate-900 truncate">{cat.department}</span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                    isCatOpen ? `rotate-180 ${theme.accentText}` : 'text-slate-500'
                  }`}
                  aria-hidden="true"
                />
              </button>

              {isCatOpen && (
                <div className="px-3 pb-3 pt-1 space-y-2 border-t border-white/70">
                  {cat.subcategories.length === 0 ? (
                    <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-white/60 border border-white/80">
                      <span className="text-xs font-medium text-slate-600">
                        No items or subcategories in {cat.department} yet
                      </span>
                      <button
                        type="button"
                        onClick={() => onQuickAddInGroup(cat.department, '')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-white/80 ${theme.softBg} ${theme.softText} ${theme.softHover} shadow-xs transition-colors whitespace-nowrap shrink-0`}
                      >
                        <PlusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Add Item</span>
                      </button>
                    </div>
                  ) : (
                    renderSubcategoryListForCategory(cat, false)
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {renderFrontProductOverlay()}
    </>
  );
}
