import { Download, FileSpreadsheet, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CatalogFilterDropdowns } from './components/CatalogFilterDropdowns';
import { ConfirmModal } from './components/ConfirmModal';
import { FloatingOrderSummary } from './components/FloatingOrderSummary';
import { ImportCsvModal } from './components/ImportCsvModal';
import { ItemModal } from './components/ItemModal';
import { ManageDepartmentsModal } from './components/ManageDepartmentsModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { NeedToOrderView } from './components/NeedToOrderView';
import { OrderCatalogGrid } from './components/OrderCatalogGrid';
import { OrderHistoryView } from './components/OrderHistoryView';
import { OrderRail } from './components/OrderRail';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import {
  VoiceAssistantModal,
  type VoiceApplyResult,
  type VoiceMatchedOrderItem,
} from './components/VoiceAssistantModal';
import type {
  AppView,
  InventoryItem,
  OrderRecord,
  ParsedSheetResult,
} from './types/inventory';
import {
  exportInventoryCsv,
  filterAndSortItems,
  getBrandSummaries,
  getDepartmentSummaries,
  mergeImportedCatalog,
  receivePendingOrder,
  renameDepartmentInState,
} from './utils/inventory';
import {
  createSeedState,
  loadInventoryState,
  saveInventoryState,
  triggerCsvDownload,
  type PersistedInventoryState,
} from './utils/storage';
import { buildExcelWorkbookBytes, triggerWorkbookDownload } from './utils/workbook';

type PendingConfirm =
  | { type: 'delete_item'; item: InventoryItem }
  | { type: 'delete_department'; department: string }
  | { type: 'complete_order'; departmentScope: string }
  | { type: 'clear_orders'; departmentScope: string }
  | { type: 'reset_seed' };

export default function App() {
  const [state, setState] = useState<PersistedInventoryState>(() => loadInventoryState());
  const [activeView, setActiveView] = useState<AppView>('inventory');
  const [selectedDepartment, setSelectedDepartment] = useState<string>('VAPES');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [orderDepartmentFilter, setOrderDepartmentFilter] = useState<string>('ALL');
  const [showOnlyOrdered, setShowOnlyOrdered] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [poNote, setPoNote] = useState('');

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemModalPreset, setItemModalPreset] = useState<{ department: string; brand: string } | null>(
    null
  );
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [manageDeptsOpen, setManageDeptsOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<PendingConfirm | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    saveInventoryState(state);
  }, [state]);

  // Keep selectedDepartment valid if tabs are renamed/deleted/imported
  useEffect(() => {
    if (selectedDepartment !== 'ALL' && !state.departments.includes(selectedDepartment)) {
      setSelectedDepartment(state.departments[0] ?? 'ALL');
      setSelectedBrand('ALL');
    }
  }, [state.departments, selectedDepartment]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
  };

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const departmentSummaries = useMemo(
    () => getDepartmentSummaries(state.items, state.departments),
    [state.items, state.departments]
  );

  // Build subcategory lists for every category so any sidebar dropdown can expand immediately
  const subcategoriesByDepartment = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const dept of state.departments) {
      const summaries = getBrandSummaries(
        state.items,
        state.brands,
        dept,
        state.customSubcategories[dept] ?? []
      );
      map[dept] = summaries.map((s) => s.brand);
    }
    return map;
  }, [state.items, state.brands, state.departments, state.customSubcategories]);

  const visibleItems = useMemo(() => {
    const filtered = filterAndSortItems(state.items, {
      departmentFilter: selectedDepartment,
      brandFilter: selectedBrand,
      statusFilter: showOnlyOrdered ? 'need_order' : 'all',
      searchQuery,
      sortField: 'name',
      sortDirection: 'asc',
    });

    const deptOrder = new Map(state.departments.map((d, idx) => [d, idx]));
    const brandOrder = new Map(state.brands.map((b, idx) => [b, idx]));

    return [...filtered].sort((a, b) => {
      const deptDiff = (deptOrder.get(a.department) ?? 9999) - (deptOrder.get(b.department) ?? 9999);
      if (deptDiff !== 0) return deptDiff;
      const brandDiff = (brandOrder.get(a.brand) ?? 9999) - (brandOrder.get(b.brand) ?? 9999);
      if (brandDiff !== 0) return brandDiff;
      return a.flavor.localeCompare(b.flavor);
    });
  }, [
    state.items,
    state.departments,
    state.brands,
    selectedDepartment,
    selectedBrand,
    showOnlyOrdered,
    searchQuery,
  ]);

  const orderItems = useMemo(
    () =>
      state.items
        .filter((i) => i.orderQty > 0)
        .sort((a, b) => {
          const deptDiff = a.department.localeCompare(b.department);
          if (deptDiff !== 0) return deptDiff;
          const brandDiff = a.brand.localeCompare(b.brand);
          if (brandDiff !== 0) return brandDiff;
          return a.flavor.localeCompare(b.flavor);
        }),
    [state.items]
  );

  const totalOrderUnits = useMemo(
    () => orderItems.reduce((sum, i) => sum + i.orderQty, 0),
    [orderItems]
  );

  const handleSelectDepartment = (dept: string) => {
    setSelectedDepartment(dept);
    setSelectedBrand('ALL');
  };

  const handleSelectCategoryAndSubcategory = (dept: string, subcat: string) => {
    setSelectedDepartment(dept);
    setSelectedBrand(subcat);
  };

  const handleUpdateOrderQty = (id: string, nextQty: number) => {
    const safe = Math.max(0, Math.floor(nextQty));
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === id ? { ...item, orderQty: safe, updatedAt: now } : item
      ),
    }));
  };

  const handleAddSubcategory = (department: string, subcategoryName: string) => {
    const clean = subcategoryName.trim();
    if (!clean) return;
    setState((prev) => {
      const existing = prev.customSubcategories[department] ?? [];
      if (existing.some((s) => s.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return {
        ...prev,
        brands: prev.brands.includes(clean) ? prev.brands : [...prev.brands, clean],
        customSubcategories: {
          ...prev.customSubcategories,
          [department]: [...existing, clean],
        },
      };
    });
    setSelectedDepartment(department);
    setSelectedBrand(clean);
    showToast(`Added subcategory "${clean}" in ${department}`);
  };

  const handleSaveItem = (payload: {
    id?: string;
    department: string;
    brand: string;
    fullName: string;
    flavor: string;
    orderQty: number;
    notes?: string;
  }) => {
    const now = new Date().toISOString();

    setState((prev) => {
      const nextDepartments = prev.departments.includes(payload.department)
        ? prev.departments
        : [...prev.departments, payload.department];

      const nextBrands = prev.brands.includes(payload.brand)
        ? prev.brands
        : [...prev.brands, payload.brand];

      if (payload.id) {
        return {
          ...prev,
          departments: nextDepartments,
          brands: nextBrands,
          items: prev.items.map((item) =>
            item.id === payload.id
              ? {
                  ...item,
                  department: payload.department,
                  brand: payload.brand,
                  fullName: payload.fullName,
                  flavor: payload.flavor,
                  orderQty: payload.orderQty,
                  notes: payload.notes,
                  updatedAt: now,
                }
              : item
          ),
        };
      }

      const newItem: InventoryItem = {
        id: `sku-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        department: payload.department,
        brand: payload.brand,
        fullName: payload.fullName,
        flavor: payload.flavor,
        onHand: 0,
        parLevel: 0,
        orderQty: payload.orderQty,
        notes: payload.notes,
        updatedAt: now,
      };

      return {
        ...prev,
        departments: nextDepartments,
        brands: nextBrands,
        items: [newItem, ...prev.items],
      };
    });

    setItemModalOpen(false);
    setEditingItem(null);
    setItemModalPreset(null);
    showToast(payload.id ? `Updated ${payload.fullName}` : `Added ${payload.fullName}`);
  };

  const handleApplyVoiceOrderMatches = (
    incomingMatches: VoiceMatchedOrderItem[]
  ): VoiceApplyResult => {
    const previousSnapshot = state;
    const now = new Date().toISOString();

    // Aggregate quantities strictly by existing catalog itemId — NEVER create new items
    const addQtyById = new Map<string, number>();
    for (const match of incomingMatches) {
      const qty = Math.max(1, Math.min(9999, Math.floor(match.quantity || 1)));
      addQtyById.set(match.itemId, Math.min(9999, (addQtyById.get(match.itemId) ?? 0) + qty));
    }

    let addedUnits = 0;
    const appliedItems: Array<VoiceMatchedOrderItem & { newOrderQty: number }> = [];

    const nextItems = state.items.map((item) => {
      const delta = addQtyById.get(item.id);
      if (!delta) return item;
      const newOrderQty = Math.min(9999, item.orderQty + delta);
      addedUnits += delta;
      appliedItems.push({
        itemId: item.id,
        fullName: item.fullName,
        flavor: item.flavor,
        department: item.department,
        subcategory: item.brand,
        quantity: delta,
        newOrderQty,
      });
      return {
        ...item,
        orderQty: newOrderQty,
        updatedAt: now,
      };
    });

    if (appliedItems.length > 0) {
      setState((prev) => ({
        ...prev,
        items: nextItems,
      }));

      // Jump to the first matched item's category so the updated card & Order Rail are visible
      setActiveView('inventory');
      setSelectedDepartment(appliedItems[0].department);
      setSelectedBrand(appliedItems.length === 1 ? appliedItems[0].subcategory : 'ALL');

      showToast(
        appliedItems.length === 1
          ? `Added +${appliedItems[0].quantity} ${appliedItems[0].fullName} to Order List`
          : `Added ${addedUnits} units across ${appliedItems.length} products to Order List`
      );
    }

    return {
      addedUnits,
      matchedCount: appliedItems.length,
      items: appliedItems,
      undo: () => {
        setState(previousSnapshot);
        showToast('Reverted Voice AI order update');
      },
    };
  };

  const handleAddDepartment = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setState((prev) => {
      if (prev.departments.some((d) => d.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return {
        ...prev,
        departments: [...prev.departments, clean],
      };
    });
    setSelectedDepartment(clean);
    setSelectedBrand('ALL');
    showToast(`Added category "${clean}"`);
  };

  const handleRenameDepartment = (oldName: string, newName: string) => {
    setState((prev) => {
      const renamed = renameDepartmentInState(prev.departments, prev.items, oldName, newName);
      const nextSubcats = { ...prev.customSubcategories };
      if (nextSubcats[oldName]) {
        nextSubcats[newName.trim()] = nextSubcats[oldName];
        delete nextSubcats[oldName];
      }
      return {
        ...prev,
        departments: renamed.departments,
        items: renamed.items,
        customSubcategories: nextSubcats,
      };
    });
    if (selectedDepartment === oldName) {
      setSelectedDepartment(newName.trim());
    }
    if (orderDepartmentFilter === oldName) {
      setOrderDepartmentFilter(newName.trim());
    }
    showToast(`Renamed "${oldName}" to "${newName.trim()}"`);
  };

  const handleImportSheet = (
    parsed: ParsedSheetResult,
    mode: 'replace_all' | 'replace_tab' | 'merge',
    targetDepartment?: string
  ) => {
    const merged = mergeImportedCatalog(state, parsed, mode, targetDepartment);

    setState((prev) => ({
      ...prev,
      departments: merged.departments,
      brands: merged.brands,
      items: merged.items,
      customSubcategories: mode === 'replace_all' ? {} : prev.customSubcategories,
    }));

    if (mode === 'replace_all') {
      setSelectedDepartment(merged.departments[0] ?? 'ALL');
      setSelectedBrand('ALL');
      const dupNote = merged.duplicatesSkipped > 0 ? ` (${merged.duplicatesSkipped} duplicates skipped)` : '';
      showToast(
        `Loaded ${merged.addedCount} unique products across ${merged.departments.length} categories${dupNote}`
      );
      return;
    }

    if (mode === 'replace_tab' && targetDepartment) {
      setSelectedDepartment(targetDepartment);
      setSelectedBrand('ALL');
      const dupNote = merged.duplicatesSkipped > 0 ? ` (${merged.duplicatesSkipped} duplicates skipped)` : '';
      showToast(`Replaced "${targetDepartment}" with ${merged.addedCount} unique products${dupNote}`);
      return;
    }

    if (parsed.departments.length === 1 && parsed.departments[0]) {
      const matchedDept =
        merged.departments.find((d) => d.toLowerCase() === parsed.departments[0].toLowerCase()) ??
        merged.departments[0];
      if (matchedDept) {
        setSelectedDepartment(matchedDept);
        setSelectedBrand('ALL');
      }
    }

    const dupNote = merged.duplicatesSkipped > 0 ? ` · ${merged.duplicatesSkipped} duplicates skipped` : '';
    showToast(`Added ${merged.addedCount} new products into categories & subcategories${dupNote}`);
  };

  const handleRequeueOrder = (record: OrderRecord) => {
    const now = new Date().toISOString();
    const qtyById = new Map(record.items.map((i) => [i.itemId, i.quantity]));
    const qtyByName = new Map(record.items.map((i) => [i.fullName.toLowerCase(), i.quantity]));

    setState((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        const qty = qtyById.get(item.id) ?? qtyByName.get(item.fullName.toLowerCase());
        if (!qty) return item;
        return { ...item, orderQty: item.orderQty + qty, updatedAt: now };
      }),
    }));
    setActiveView('orders');
    showToast(`Re-added ${record.totalUnits} units to Order List`);
  };

  const handleExportCsv = (mode: 'full' | 'order_only', deptScope = 'ALL') => {
    const targetItems =
      deptScope === 'ALL'
        ? state.items
        : state.items.filter((i) => i.department === deptScope);
    const csv = exportInventoryCsv(targetItems, mode);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const slug =
      deptScope === 'ALL'
        ? 'all-categories'
        : deptScope.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename =
      mode === 'order_only'
        ? `stocksheet-order-list-${slug}-${dateStamp}.csv`
        : `stocksheet-catalog-${slug}-${dateStamp}.csv`;
    triggerCsvDownload(csv, filename);
    showToast(mode === 'order_only' ? 'Exported Order List CSV' : 'Exported Catalog CSV');
  };

  const handleExportWorkbook = () => {
    const bytes = buildExcelWorkbookBytes(state.items, state.departments);
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerWorkbookDownload(bytes, `stocksheet-store-orders-${dateStamp}.xlsx`);
    showToast(`Exported ${state.departments.length}-tab Excel workbook (.xlsx)`);
  };

  const handleExecuteConfirm = () => {
    if (!confirmDialog) return;

    if (confirmDialog.type === 'delete_item') {
      const target = confirmDialog.item;
      setState((prev) => ({
        ...prev,
        items: prev.items.filter((i) => i.id !== target.id),
      }));
      showToast(`Deleted ${target.fullName}`);
    } else if (confirmDialog.type === 'delete_department') {
      const dept = confirmDialog.department;
      setState((prev) => {
        const nextSubcats = { ...prev.customSubcategories };
        delete nextSubcats[dept];
        return {
          ...prev,
          departments: prev.departments.filter((d) => d !== dept),
          items: prev.items.filter((i) => i.department !== dept),
          customSubcategories: nextSubcats,
        };
      });
      if (selectedDepartment === dept) {
        setSelectedDepartment('ALL');
        setSelectedBrand('ALL');
      }
      showToast(`Removed category "${dept}"`);
    } else if (confirmDialog.type === 'complete_order') {
      const scope = confirmDialog.departmentScope;
      const { updatedItems, record } = receivePendingOrder(
        state.items,
        poNote,
        new Date().toISOString(),
        scope
      );
      if (record) {
        setState((prev) => ({
          ...prev,
          items: updatedItems,
          history: [record, ...prev.history],
        }));
        setPoNote('');
        setOrderDepartmentFilter('ALL');
        showToast(`Logged order (${record.totalUnits} units) to Order History`);
      }
    } else if (confirmDialog.type === 'clear_orders') {
      const scope = confirmDialog.departmentScope;
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.orderQty > 0 && (scope === 'ALL' || item.department === scope)
            ? { ...item, orderQty: 0, updatedAt: now }
            : item
        ),
      }));
      showToast(
        scope === 'ALL'
          ? 'Cleared all queued order quantities'
          : `Cleared ${scope} order quantities`
      );
    } else if (confirmDialog.type === 'reset_seed') {
      const seed = createSeedState();
      setState(seed);
      setSelectedDepartment('VAPES');
      setSelectedBrand('ALL');
      setOrderDepartmentFilter('ALL');
      setShowOnlyOrdered(false);
      setSearchQuery('');
      setPoNote('');
      showToast('Reset to original 8-tab store catalog');
    }

    setConfirmDialog(null);
  };

  const confirmModalCopy = useMemo(() => {
    if (!confirmDialog) return null;
    if (confirmDialog.type === 'delete_item') {
      return {
        title: 'Delete catalog item?',
        description: `Remove "${confirmDialog.item.fullName}" from ${confirmDialog.item.department} → ${confirmDialog.item.brand}.`,
        confirmLabel: 'Delete Item',
        tone: 'danger' as const,
      };
    }
    if (confirmDialog.type === 'delete_department') {
      return {
        title: `Delete "${confirmDialog.department}" category?`,
        description: `This removes the "${confirmDialog.department}" category and all items inside it.`,
        confirmLabel: 'Delete Category',
        tone: 'danger' as const,
      };
    }
    if (confirmDialog.type === 'complete_order') {
      const scope = confirmDialog.departmentScope;
      const scoped =
        scope === 'ALL' ? orderItems : orderItems.filter((i) => i.department === scope);
      const units = scoped.reduce((s, i) => s + i.orderQty, 0);
      return {
        title: scope === 'ALL' ? 'Mark order as placed?' : `Mark ${scope} order as placed?`,
        description: `Save ${units} units across ${scoped.length} items to Order History and clear those items from the active Order List.`,
        confirmLabel: 'Mark Ordered & Log',
        tone: 'primary' as const,
      };
    }
    if (confirmDialog.type === 'clear_orders') {
      const scope = confirmDialog.departmentScope;
      return {
        title: scope === 'ALL' ? 'Clear entire order list?' : `Clear ${scope} orders?`,
        description:
          scope === 'ALL'
            ? 'Reset all queued order quantities back to 0 across all categories.'
            : `Reset queued order quantities back to 0 inside ${scope}.`,
        confirmLabel: 'Clear Quantities',
        tone: 'danger' as const,
      };
    }
    return {
      title: 'Reset to original store catalog?',
      description:
        'Restore all 8 store categories, original VAPES flavors, and starter catalogs. Logged order history will be cleared.',
      confirmLabel: 'Reset Catalog',
      tone: 'danger' as const,
    };
  }, [confirmDialog, orderItems]);

  return (
    <div id="top" className="min-h-screen relative text-slate-900 isolate">
      {/* Fixed Soft Pastel Ambient Backdrop for iPhone Liquid Glass Refraction */}
      <div className="liquid-glass-backdrop -z-10" aria-hidden="true" />

      <div className="min-h-screen flex">
        <Sidebar
          activeView={activeView}
          selectedDepartment={selectedDepartment}
          selectedBrand={selectedBrand}
          departments={state.departments}
          subcategoriesByDepartment={subcategoriesByDepartment}
          totalOrderUnits={totalOrderUnits}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          onSelectView={setActiveView}
          onSelectDepartment={handleSelectDepartment}
          onSelectCategoryAndSubcategory={handleSelectCategoryAndSubcategory}
          onAddSubcategory={handleAddSubcategory}
          onOpenManageTabs={() => setManageDeptsOpen(true)}
          onExportWorkbook={handleExportWorkbook}
          onRequestReset={() => setConfirmDialog({ type: 'reset_seed' })}
        />

        <div className="flex-1 min-w-0 flex flex-col pb-16 lg:pb-0">
          <TopBar
            activeView={activeView}
            selectedDepartment={selectedDepartment}
            selectedBrand={selectedBrand}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onOpenVoiceAssistant={() => setVoiceModalOpen(true)}
            onOpenImport={() => setImportModalOpen(true)}
            onOpenAddItem={() => {
              setEditingItem(null);
              setItemModalPreset(null);
              setItemModalOpen(true);
            }}
          />

          <main className="flex-1 min-w-0 flex">
            {activeView === 'inventory' && (
              <>
                <div className="flex-1 min-w-0 p-3.5 sm:p-5 pb-24 lg:pb-20 space-y-4">
                  {/* Frosted Glass Search + Filter + Export Toolbar */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <div className="relative flex-1 min-w-0">
                      <Search
                        className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={
                          selectedDepartment === 'ALL'
                            ? 'Search items, subcategories, or flavors...'
                            : `Search inside ${selectedDepartment}...`
                        }
                        aria-label="Search items to order"
                        className="w-full pl-10 pr-9 min-h-[42px] sm:min-h-[38px] text-sm ios-glass-input rounded-2xl text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          data-glass="plain"
                          onClick={() => setSearchQuery('')}
                          aria-label="Clear search query"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                      <div
                        role="tablist"
                        aria-label="Filter catalog items"
                        className="inline-flex items-center p-1 bg-white/45 backdrop-blur-xl border border-white/80 rounded-2xl shadow-xs"
                      >
                        <button
                          type="button"
                          role="tab"
                          data-glass={!showOnlyOrdered ? undefined : 'plain'}
                          aria-selected={!showOnlyOrdered}
                          onClick={() => setShowOnlyOrdered(false)}
                          className={`px-3 min-h-[34px] sm:min-h-[30px] text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                            !showOnlyOrdered
                              ? 'bg-white/80 text-slate-900'
                              : 'text-slate-600 hover:text-slate-950'
                          }`}
                        >
                          All Items
                        </button>
                        <button
                          type="button"
                          role="tab"
                          data-glass={showOnlyOrdered ? undefined : 'plain'}
                          aria-selected={showOnlyOrdered}
                          onClick={() => setShowOnlyOrdered(true)}
                          className={`px-3 min-h-[34px] sm:min-h-[30px] text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                            showOnlyOrdered
                              ? 'bg-white/80 text-rose-700'
                              : 'text-slate-600 hover:text-slate-950'
                          }`}
                        >
                          In Order List
                        </button>
                      </div>

                      <div className="hidden sm:flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleExportCsv('order_only', selectedDepartment)}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-slate-700 bg-white/75 hover:bg-white border border-white/85 rounded-2xl shadow-xs transition-colors whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Order CSV</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleExportWorkbook}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-emerald-900 bg-emerald-100/75 hover:bg-emerald-100 border border-white/85 rounded-2xl shadow-xs transition-colors whitespace-nowrap"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Export .xlsx</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Compact Side-by-Side Equal-Size Category Buttons */}
                  <CatalogFilterDropdowns
                    departments={state.departments}
                    selectedDepartment={selectedDepartment}
                    onSelectDepartment={handleSelectDepartment}
                  />

                  <OrderCatalogGrid
                    items={visibleItems}
                    selectedDepartment={selectedDepartment}
                    selectedBrand={selectedBrand}
                    searchQuery={searchQuery}
                    onUpdateOrderQty={handleUpdateOrderQty}
                    onEditItem={(item) => {
                      setEditingItem(item);
                      setItemModalPreset(null);
                      setItemModalOpen(true);
                    }}
                    onDeleteItem={(item) => setConfirmDialog({ type: 'delete_item', item })}
                    onQuickAddInGroup={(dept, brand) => {
                      setEditingItem(null);
                      setItemModalPreset({ department: dept, brand });
                      setItemModalOpen(true);
                    }}
                    onResetFilters={() => {
                      setSearchQuery('');
                      setShowOnlyOrdered(false);
                      setSelectedBrand('ALL');
                    }}
                  />
                </div>

                <OrderRail
                  orderItems={orderItems}
                  onUpdateOrderQty={handleUpdateOrderQty}
                  onExportWorkbook={handleExportWorkbook}
                  onOpenCompleteModal={() =>
                    setConfirmDialog({ type: 'complete_order', departmentScope: 'ALL' })
                  }
                  onOpenFullOrderView={() => setActiveView('orders')}
                  onRequestClearOrders={() =>
                    setConfirmDialog({ type: 'clear_orders', departmentScope: 'ALL' })
                  }
                />

                <FloatingOrderSummary
                  uniqueSkuCount={orderItems.length}
                  totalUnits={totalOrderUnits}
                  onOpenOrderList={() => setActiveView('orders')}
                />
              </>
            )}

            {activeView === 'orders' && (
              <NeedToOrderView
                orderItems={orderItems}
                orderDepartmentFilter={orderDepartmentFilter}
                onChangeOrderDepartmentFilter={setOrderDepartmentFilter}
                poNote={poNote}
                onChangePoNote={setPoNote}
                onUpdateOrderQty={handleUpdateOrderQty}
                onExportOrderCsv={() => handleExportCsv('order_only', orderDepartmentFilter)}
                onExportWorkbook={handleExportWorkbook}
                onRequestComplete={() =>
                  setConfirmDialog({ type: 'complete_order', departmentScope: orderDepartmentFilter })
                }
                onRequestClearOrders={() =>
                  setConfirmDialog({ type: 'clear_orders', departmentScope: orderDepartmentFilter })
                }
                onGoToCatalog={() => setActiveView('inventory')}
              />
            )}

            {activeView === 'history' && (
              <OrderHistoryView
                history={state.history}
                onRequeueOrder={handleRequeueOrder}
                onGoToOrders={() => setActiveView('orders')}
              />
            )}
          </main>
        </div>
      </div>

      <MobileBottomNav
        activeView={activeView}
        totalOrderUnits={totalOrderUnits}
        onSelectView={setActiveView}
      />

      <ItemModal
        open={itemModalOpen}
        editingItem={editingItem}
        departments={state.departments}
        allItems={state.items}
        customSubcategories={state.customSubcategories}
        defaultDepartment={itemModalPreset?.department ?? selectedDepartment}
        defaultBrand={itemModalPreset?.brand ?? selectedBrand}
        onClose={() => {
          setItemModalOpen(false);
          setEditingItem(null);
          setItemModalPreset(null);
        }}
        onSave={handleSaveItem}
      />

      <VoiceAssistantModal
        open={voiceModalOpen}
        catalogItems={state.items}
        onClose={() => setVoiceModalOpen(false)}
        onApplyOrderMatches={handleApplyVoiceOrderMatches}
        onJumpToCategory={(dept, subcat) => {
          setActiveView('inventory');
          setSelectedDepartment(dept);
          setSelectedBrand(subcat || 'ALL');
        }}
        onOpenOrderList={() => setActiveView('orders')}
      />

      <ImportCsvModal
        open={importModalOpen}
        departments={state.departments}
        activeDepartment={selectedDepartment}
        onClose={() => setImportModalOpen(false)}
        onImport={handleImportSheet}
      />

      <ManageDepartmentsModal
        open={manageDeptsOpen}
        departments={departmentSummaries}
        onClose={() => setManageDeptsOpen(false)}
        onAddDepartment={handleAddDepartment}
        onRenameDepartment={handleRenameDepartment}
        onDeleteDepartment={(department) =>
          setConfirmDialog({ type: 'delete_department', department })
        }
      />

      <ConfirmModal
        open={Boolean(confirmDialog)}
        title={confirmModalCopy?.title ?? ''}
        description={confirmModalCopy?.description ?? ''}
        confirmLabel={confirmModalCopy?.confirmLabel ?? 'Confirm'}
        variant={confirmModalCopy?.tone ?? 'primary'}
        noteValue={confirmDialog?.type === 'complete_order' ? poNote : undefined}
        noteLabel="Order Note / Supplier Name (optional)"
        notePlaceholder="e.g. Friday wholesaler order"
        onNoteChange={confirmDialog?.type === 'complete_order' ? setPoNote : undefined}
        onConfirm={handleExecuteConfirm}
        onCancel={() => setConfirmDialog(null)}
      />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-36 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 bg-slate-900/85 backdrop-blur-xl text-white text-xs font-semibold rounded-2xl shadow-xl ring-1 ring-white/20 whitespace-nowrap"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
