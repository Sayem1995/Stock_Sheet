import { Cloud, Download, FileSpreadsheet, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BrandLogo } from './components/BrandLogo';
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
import { StoreTeamModal } from './components/StoreTeamModal';
import { TopBar } from './components/TopBar';
import {
  VoiceAssistantModal,
  type VoiceApplyResult,
  type VoiceMatchedOrderItem,
} from './components/VoiceAssistantModal';
import { useFirebaseAuth } from './contexts/FirebaseContext';
import type {
  AppView,
  InventoryItem,
  OrderRecord,
  ParsedSheetResult,
} from './types/inventory';
import {
  IPHONE_SCREEN_REPLACEMENT_MODELS,
  PHONE_SCREEN_DEPARTMENT,
  PHONE_SCREEN_SUBCATEGORY,
} from './data/departmentsSeed';
import {
  compareHookahFlavorItems,
  HOOKAH_SUBCATEGORY_CATALOG,
  HOOKAH_SUBCATEGORY_NAMES,
  LEGACY_HOOKAH_SEPARATE_DEPARTMENT,
  resolveHookahFlavorTarget,
} from './data/hookahFlavorSeed';
import {
  cloudAddDepartment,
  cloudAddItemsToSubcategory,
  cloudAddSubcategory,
  cloudBatchUpdateOrderQtys,
  cloudCleanupAutoSeededHookahDepartment,
  cloudCompleteOrder,
  cloudDeleteDepartment,
  cloudDeleteItem,
  cloudRenameDepartment,
  cloudReplaceOrMergeCatalog,
  cloudSaveItem,
  cloudUpdateOrderQty,
  isOfflineOrUnavailableError,
  sanitizeDocId,
  subscribeToCloudStore,
  type CloudStoreSubscription,
} from './utils/firestoreSync';
import {
  canonicalProductKey,
  exportInventoryCsv,
  filterAndSortItems,
  getBrandSummaries,
  getDepartmentSummaries,
  makeItemId,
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
import {
  inviteStoreMember,
  leaveSharedStore,
  loadPreferredStoreId,
  removeStoreMember,
  savePreferredStoreId,
  subscribeToTeamInvites,
  type StoreInviteRecord,
} from './utils/teamSync';
import { buildExcelWorkbookBytes, triggerWorkbookDownload } from './utils/workbook';

type PendingConfirm =
  | { type: 'delete_item'; item: InventoryItem }
  | { type: 'delete_department'; department: string }
  | { type: 'complete_order'; departmentScope: string }
  | { type: 'clear_orders'; departmentScope: string }
  | { type: 'reset_seed' };

const PHONE_SCREEN_ORDER_MAP = new Map<string, number>(
  IPHONE_SCREEN_REPLACEMENT_MODELS.map((model, idx) => [model.toLowerCase(), idx])
);

function compareSubcategoryItems(a: InventoryItem, b: InventoryItem): number {
  const lowerBrand = a.brand.trim().toLowerCase();
  if (lowerBrand === PHONE_SCREEN_SUBCATEGORY.toLowerCase()) {
    const aIdx = PHONE_SCREEN_ORDER_MAP.get(a.flavor.trim().toLowerCase());
    const bIdx = PHONE_SCREEN_ORDER_MAP.get(b.flavor.trim().toLowerCase());
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
  }
  if (lowerBrand.includes('hookah flavor')) {
    return compareHookahFlavorItems(a, b);
  }
  return a.flavor.localeCompare(b.flavor, undefined, { numeric: true, sensitivity: 'base' });
}

export default function App() {
  const { user, authReady, signingIn, authError, signInWithGoogle, signOutUser, clearAuthError } =
    useFirebaseAuth();

  const [state, setState] = useState<PersistedInventoryState>(() => loadInventoryState());
  const stateRef = useRef(state);
  stateRef.current = state;

  const [cloudFatalError, setCloudFatalError] = useState<Error | null>(null);
  const [activeView, setActiveView] = useState<AppView>('inventory');
  const [selectedDepartment, setSelectedDepartment] = useState<string>('VAPES');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [orderDepartmentFilter, setOrderDepartmentFilter] = useState<string>('ALL');
  const [showOnlyOrdered, setShowOnlyOrdered] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [poNote, setPoNote] = useState('');
  const mainSearchInputRef = useRef<HTMLInputElement>(null);
  const searchResultsAnchorRef = useRef<HTMLDivElement>(null);
  const isMainSearching = searchQuery.trim().length > 0;

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemModalPreset, setItemModalPreset] = useState<{ department: string; brand: string } | null>(
    null
  );
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [manageDeptsOpen, setManageDeptsOpen] = useState(false);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<PendingConfirm | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [cloudSynced, setCloudSynced] = useState(false);
  const [incomingInvites, setIncomingInvites] = useState<StoreInviteRecord[]>([]);
  const [outgoingInvites, setOutgoingInvites] = useState<StoreInviteRecord[]>([]);
  const [invitesReady, setInvitesReady] = useState(false);
  const [preferredStoreId, setPreferredStoreId] = useState<string | null>(null);
  const cloudSyncRef = useRef<CloudStoreSubscription | null>(null);

  if (cloudFatalError) {
    throw cloudFatalError;
  }

  const isFatalCloudError = (error: unknown): boolean => {
    if (isOfflineOrUnavailableError(error)) return false;
    const rawMsg =
      error instanceof Error ? error.message : typeof error === 'string' ? error : String(error ?? '');
    let innerMsg = rawMsg;
    try {
      const parsed = JSON.parse(rawMsg) as { error?: string };
      if (typeof parsed.error === 'string') {
        innerMsg = parsed.error;
      }
    } catch {
      // Not a JSON-wrapped Firestore error
    }
    if (isOfflineOrUnavailableError(innerMsg)) return false;
    const lower = innerMsg.toLowerCase();
    return (
      lower.includes('quota') ||
      lower.includes('resource-exhausted') ||
      lower.includes('permission') ||
      lower.includes('insufficient permissions')
    );
  };

  const runCloudMutation = (task: () => Promise<void>) => {
    void task().catch((error) => {
      if (error instanceof Error && isFatalCloudError(error)) {
        setCloudFatalError(error);
        return;
      }
      console.warn('Transient cloud write hiccup (retrying sync in background):', error);
      setToastMessage('Connection hiccup — retrying cloud sync...');
      void cloudSyncRef.current?.forceSyncNow();
    });
  };

  const userUid = user?.uid ?? null;

  // Live subscription to store team invitations (incoming shared stores & outgoing members)
  useEffect(() => {
    if (!authReady || !user) {
      setIncomingInvites([]);
      setOutgoingInvites([]);
      setInvitesReady(false);
      setPreferredStoreId(null);
      return;
    }

    setInvitesReady(false);
    setPreferredStoreId(loadPreferredStoreId(user.uid));

    const unsubscribe = subscribeToTeamInvites(user, {
      onIncomingInvites: (invites, ready) => {
        setIncomingInvites(invites);
        if (ready) setInvitesReady(true);
      },
      onOutgoingInvites: (invites) => {
        setOutgoingInvites(invites);
      },
      onMemberActivated: (invite) => {
        setPreferredStoreId(invite.storeId);
        savePreferredStoreId(user.uid, invite.storeId);
        setToastMessage(`Joined ${invite.ownerName}'s store live`);
      },
    });

    return () => {
      unsubscribe();
    };
  }, [authReady, user]);

  // Determine the active store workspace (defaults to invited shared store for team members, or own store for owners)
  const activeStoreId = useMemo(() => {
    if (!userUid || !invitesReady) return null;
    if (preferredStoreId) {
      if (
        preferredStoreId === userUid ||
        incomingInvites.some((inv) => inv.storeId === preferredStoreId)
      ) {
        return preferredStoreId;
      }
    }
    if (incomingInvites.length > 0) {
      return incomingInvites[0].storeId;
    }
    return userUid;
  }, [userUid, invitesReady, preferredStoreId, incomingInvites]);

  const isStoreOwner = Boolean(userUid && activeStoreId === userUid);
  const activeSharedInvite = useMemo(
    () => incomingInvites.find((inv) => inv.storeId === activeStoreId) ?? null,
    [incomingInvites, activeStoreId]
  );
  const activeStoreOwnerName =
    activeSharedInvite?.ownerName ?? (user?.displayName || 'My Store');
  const activeStoreLabel = isStoreOwner ? 'My Store (Owner)' : `${activeStoreOwnerName}'s Store`;

  useEffect(() => {
    if (!cloudSynced || !isStoreOwner) return;
    saveInventoryState(state);
  }, [state, cloudSynced, isStoreOwner]);

  // Real-time Firestore listener on the active store (own store OR shared team store)
  useEffect(() => {
    if (!authReady || !userUid || !activeStoreId) {
      cloudSyncRef.current = null;
      setCloudSynced(false);
      return;
    }
    setCloudSynced(false);
    const seedFallback = isStoreOwner ? stateRef.current : createSeedState();
    const subscription = subscribeToCloudStore(
      activeStoreId,
      seedFallback,
      {
        onStateSync: (remoteState) => {
          setState(remoteState);
        },
        onSyncReady: () => {
          setCloudSynced(true);
          setToastMessage(
            isStoreOwner
              ? 'Cloud sync active — changes update live on all devices'
              : `Connected live to ${activeStoreOwnerName}'s store`
          );
        },
        onSyncError: (err) => {
          if (!isFatalCloudError(err)) {
            console.warn('Transient cloud sync hiccup ignored:', err);
            return;
          }
          // If a member's access was just revoked by the owner, cleanly fall back to their own store
          if (!isStoreOwner && userUid) {
            setPreferredStoreId(userUid);
            savePreferredStoreId(userUid, userUid);
            setToastMessage('Shared store access ended — switched to your store');
            return;
          }
          setCloudFatalError(err);
        },
      },
      { allowSeed: isStoreOwner }
    );
    cloudSyncRef.current = subscription;
    return () => {
      subscription.unsubscribe();
      if (cloudSyncRef.current === subscription) {
        cloudSyncRef.current = null;
      }
    };
  }, [authReady, userUid, activeStoreId, isStoreOwner, activeStoreOwnerName]);

  useEffect(() => {
    if (!authError || !user) return;
    setToastMessage(authError);
    clearAuthError();
  }, [authError, user, clearAuthError]);

  // Keep selectedDepartment valid if tabs are renamed/deleted/imported
  useEffect(() => {
    if (selectedDepartment !== 'ALL' && !state.departments.includes(selectedDepartment)) {
      setSelectedDepartment(state.departments[0] ?? 'ALL');
      setSelectedBrand('ALL');
    }
  }, [state.departments, selectedDepartment]);

  // One-time safe additive sync: if the owner's live store has 0 items in PHONE SCREEN,
  // populate iPhone 8 through iPhone 18 Pro Max screen replacement models without touching any existing data.
  const phoneScreenSeedAttemptedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!cloudSynced || !isStoreOwner || !activeStoreId) return;
    if (phoneScreenSeedAttemptedRef.current === activeStoreId) return;

    const storageKey = `stocksheet_phone_screen_seed_v1_${activeStoreId}`;
    try {
      if (window.localStorage.getItem(storageKey) === 'done') {
        phoneScreenSeedAttemptedRef.current = activeStoreId;
        return;
      }
    } catch {
      // Ignore storage access errors
    }

    const currentState = stateRef.current;

    // Resolve the user's exact PHONE SCREEN department & subcategory casing if already created
    let targetDept: string =
      currentState.departments.find(
        (d) => d.trim().toLowerCase() === PHONE_SCREEN_DEPARTMENT.toLowerCase()
      ) ?? PHONE_SCREEN_DEPARTMENT;
    let targetSubcat: string = PHONE_SCREEN_SUBCATEGORY;

    for (const [dept, subcats] of Object.entries(currentState.customSubcategories)) {
      const match = subcats.find(
        (s) => s.trim().toLowerCase() === PHONE_SCREEN_SUBCATEGORY.toLowerCase()
      );
      if (match) {
        targetDept = dept;
        targetSubcat = match;
        break;
      }
    }

    const existingPhoneScreenItems = currentState.items.filter(
      (item) => item.brand.trim().toLowerCase() === targetSubcat.trim().toLowerCase()
    );

    phoneScreenSeedAttemptedRef.current = activeStoreId;

    if (existingPhoneScreenItems.length > 0) {
      try {
        window.localStorage.setItem(storageKey, 'done');
      } catch {
        // Ignore storage errors
      }
      return;
    }

    const now = new Date().toISOString();
    const existingIds = new Set(currentState.items.map((item) => sanitizeDocId(item.id, 'sku')));
    const newItems: InventoryItem[] = [];

    for (const modelName of IPHONE_SCREEN_REPLACEMENT_MODELS) {
      const id = sanitizeDocId(`sku-phone-screen-${modelName.toLowerCase()}`, 'sku');
      if (existingIds.has(id)) continue;
      existingIds.add(id);
      newItems.push({
        id,
        department: targetDept,
        brand: targetSubcat,
        fullName: modelName,
        flavor: modelName,
        onHand: 0,
        parLevel: 0,
        orderQty: 0,
        notes: 'Screen replacement',
        updatedAt: now,
      });
    }

    if (newItems.length === 0) return;

    setState((prev) => {
      const prevIds = new Set(prev.items.map((i) => sanitizeDocId(i.id, 'sku')));
      const dedupedNew = newItems.filter((i) => !prevIds.has(sanitizeDocId(i.id, 'sku')));
      if (dedupedNew.length === 0) return prev;
      return {
        ...prev,
        departments: prev.departments.includes(targetDept)
          ? prev.departments
          : [...prev.departments, targetDept],
        brands: prev.brands.includes(targetSubcat)
          ? prev.brands
          : [...prev.brands, targetSubcat],
        items: [...prev.items, ...dedupedNew],
      };
    });

    runCloudMutation(async () => {
      await cloudAddItemsToSubcategory(activeStoreId, targetDept, targetSubcat, newItems);
      try {
        window.localStorage.setItem(storageKey, 'done');
      } catch {
        // Ignore storage errors
      }
    });
    setToastMessage(`Added ${newItems.length} iPhone screen replacement models to ${targetSubcat}`);
  }, [cloudSynced, isStoreOwner, activeStoreId]);

  // One-time safe additive sync: places all 4 Hookah sub-categories
  // (Al Fakher 50G, Al Fakher 250G, Adalya 50G, Adalya 250G — 194 flavors) directly inside
  // the user's "Hookah Flavor" subcategory under SMOKING ACCESSORIES, and cleans up any
  // untouched v1 auto-seeded items from the stray top-level HOOKAH FLAVOR tab if present.
  const hookahSeedAttemptedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!cloudSynced || !isStoreOwner || !activeStoreId) return;
    if (hookahSeedAttemptedRef.current === activeStoreId) return;

    const storageKey = `stocksheet_hookah_flavors_in_smoking_v2_${activeStoreId}`;
    try {
      if (window.localStorage.getItem(storageKey) === 'done') {
        hookahSeedAttemptedRef.current = activeStoreId;
        return;
      }
    } catch {
      // Ignore storage access errors
    }

    const currentState = stateRef.current;
    hookahSeedAttemptedRef.current = activeStoreId;

    const { department: targetDept, subcategory: targetSubcat } = resolveHookahFlavorTarget(
      currentState.departments,
      currentState.customSubcategories,
      currentState.items
    );

    const existingIds = new Set(currentState.items.map((item) => sanitizeDocId(item.id, 'sku')));
    const existingKeys = new Set(
      currentState.items.map((item) =>
        canonicalProductKey(item.department, item.brand, item.fullName, item.flavor)
      )
    );

    const now = new Date().toISOString();
    const newItems: InventoryItem[] = [];

    for (const group of HOOKAH_SUBCATEGORY_CATALOG) {
      for (const flavor of group.flavors) {
        const fullName = `${group.name} - ${flavor}`;
        const key = canonicalProductKey(targetDept, targetSubcat, fullName, fullName);
        if (existingKeys.has(key)) continue;

        const id = sanitizeDocId(makeItemId(targetSubcat, fullName, targetDept), 'sku');
        if (existingIds.has(id)) continue;

        existingKeys.add(key);
        existingIds.add(id);
        newItems.push({
          id,
          department: targetDept,
          brand: targetSubcat,
          fullName,
          flavor: fullName,
          onHand: 0,
          parLevel: 0,
          orderQty: 0,
          notes: group.name,
          updatedAt: now,
        });
      }
    }

    // Detect untouched v1 auto-seeded items inside the stray separate "HOOKAH FLAVOR" department
    const v1SeedIds = new Set<string>();
    for (const group of HOOKAH_SUBCATEGORY_CATALOG) {
      for (const flavor of group.flavors) {
        const fullName = `${group.name} — ${flavor}`;
        v1SeedIds.add(
          sanitizeDocId(makeItemId(group.name, fullName, LEGACY_HOOKAH_SEPARATE_DEPARTMENT), 'sku')
        );
      }
    }

    const legacyItemsToDelete = currentState.items
      .filter(
        (item) =>
          item.department === LEGACY_HOOKAH_SEPARATE_DEPARTMENT &&
          item.orderQty === 0 &&
          v1SeedIds.has(sanitizeDocId(item.id, 'sku'))
      )
      .map((item) => item.id);

    const legacyItemIdSet = new Set(legacyItemsToDelete);
    const remainingInLegacyDept = currentState.items.filter(
      (item) =>
        item.department === LEGACY_HOOKAH_SEPARATE_DEPARTMENT && !legacyItemIdSet.has(item.id)
    );
    const hasLegacyDept = currentState.departments.includes(LEGACY_HOOKAH_SEPARATE_DEPARTMENT);
    const removeLegacyDept =
      hasLegacyDept &&
      targetDept !== LEGACY_HOOKAH_SEPARATE_DEPARTMENT &&
      remainingInLegacyDept.length === 0 &&
      (legacyItemsToDelete.length > 0 ||
        (currentState.customSubcategories[LEGACY_HOOKAH_SEPARATE_DEPARTMENT]?.length ?? 0) > 0);
    const legacySubcatsToDelete = removeLegacyDept ? [...HOOKAH_SUBCATEGORY_NAMES] : [];

    if (newItems.length === 0 && legacyItemsToDelete.length === 0 && !removeLegacyDept) {
      try {
        window.localStorage.setItem(storageKey, 'done');
      } catch {
        // Ignore storage errors
      }
      return;
    }

    setState((prev) => {
      const prevIds = new Set(prev.items.map((i) => sanitizeDocId(i.id, 'sku')));
      const dedupedNew = newItems.filter((i) => !prevIds.has(sanitizeDocId(i.id, 'sku')));
      const filteredItems =
        legacyItemIdSet.size > 0
          ? prev.items.filter((i) => !legacyItemIdSet.has(i.id))
          : prev.items;

      const nextCustomSubcategories = { ...prev.customSubcategories };
      if (removeLegacyDept) {
        delete nextCustomSubcategories[LEGACY_HOOKAH_SEPARATE_DEPARTMENT];
      }
      const prevTargetCustom = nextCustomSubcategories[targetDept] ?? [];
      if (!prevTargetCustom.includes(targetSubcat)) {
        nextCustomSubcategories[targetDept] = [...prevTargetCustom, targetSubcat];
      }

      let nextDepartments = removeLegacyDept
        ? prev.departments.filter((d) => d !== LEGACY_HOOKAH_SEPARATE_DEPARTMENT)
        : [...prev.departments];
      if (!nextDepartments.includes(targetDept)) {
        nextDepartments = [...nextDepartments, targetDept];
      }

      const legacySubcatSet = new Set(legacySubcatsToDelete);
      const nextBrands = Array.from(
        new Set([
          ...prev.brands.filter((b) => !legacySubcatSet.has(b)),
          targetSubcat,
        ])
      );

      return {
        ...prev,
        departments: nextDepartments,
        brands: nextBrands,
        customSubcategories: nextCustomSubcategories,
        items: [...filteredItems, ...dedupedNew],
      };
    });

    runCloudMutation(async () => {
      if (newItems.length > 0) {
        await cloudAddItemsToSubcategory(activeStoreId, targetDept, targetSubcat, newItems);
      }
      if (legacyItemsToDelete.length > 0 || removeLegacyDept) {
        await cloudCleanupAutoSeededHookahDepartment(
          activeStoreId,
          LEGACY_HOOKAH_SEPARATE_DEPARTMENT,
          legacyItemsToDelete,
          legacySubcatsToDelete,
          removeLegacyDept
        );
      }
      try {
        window.localStorage.setItem(storageKey, 'done');
      } catch {
        // Ignore storage errors
      }
    });

    if (newItems.length > 0) {
      setToastMessage(
        `Added ${newItems.length} hookah flavors (4 sub-categories) into ${targetSubcat}`
      );
    }
  }, [cloudSynced, isStoreOwner, activeStoreId]);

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
    const isGlobalSearch = searchQuery.trim().length > 0;
    const filtered = filterAndSortItems(state.items, {
      departmentFilter: isGlobalSearch ? 'ALL' : selectedDepartment,
      brandFilter: isGlobalSearch ? 'ALL' : selectedBrand,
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
      return compareSubcategoryItems(a, b);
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
          return compareSubcategoryItems(a, b);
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
    setSearchQuery('');
  };

  const handleSelectCategoryAndSubcategory = (dept: string, subcat: string) => {
    setSelectedDepartment(dept);
    setSelectedBrand(subcat);
    setSearchQuery('');
  };

  const handleUpdateOrderQty = (id: string, nextQty: number) => {
    const safe = Math.max(0, Math.min(100000, Math.floor(nextQty)));
    const now = new Date().toISOString();
    const targetItem = stateRef.current.items.find((item) => item.id === id);
    setState((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === id ? { ...item, orderQty: safe, updatedAt: now } : item
      ),
    }));
    if (activeStoreId && targetItem) {
      runCloudMutation(() => cloudUpdateOrderQty(activeStoreId, targetItem, safe));
    }
  };

  const handleAddSubcategory = (department: string, subcategoryName: string) => {
    const clean = subcategoryName.trim();
    if (!clean) return;
    const current = stateRef.current;
    const existingCustom = current.customSubcategories[department] ?? [];
    const existingItemBrands = current.items
      .filter((i) => i.department === department)
      .map((i) => i.brand);
    if (
      existingCustom.some((s) => s.toLowerCase() === clean.toLowerCase()) ||
      existingItemBrands.some((b) => b.toLowerCase() === clean.toLowerCase())
    ) {
      setActiveView('inventory');
      setSelectedDepartment(department);
      const matched =
        existingCustom.find((s) => s.toLowerCase() === clean.toLowerCase()) ??
        existingItemBrands.find((b) => b.toLowerCase() === clean.toLowerCase()) ??
        clean;
      setSelectedBrand(matched);
      return;
    }

    setState((prev) => {
      const prevCustom = prev.customSubcategories[department] ?? [];
      if (prevCustom.some((s) => s.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return {
        ...prev,
        departments: prev.departments.includes(department)
          ? prev.departments
          : [...prev.departments, department],
        brands: prev.brands.includes(clean) ? prev.brands : [...prev.brands, clean],
        customSubcategories: {
          ...prev.customSubcategories,
          [department]: [...prevCustom, clean],
        },
      };
    });
    if (activeStoreId) {
      runCloudMutation(() => cloudAddSubcategory(activeStoreId, department, clean));
    }
    setActiveView('inventory');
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
    const current = stateRef.current;
    const isNew = !payload.id;
    const existingTarget = payload.id
      ? current.items.find((i) => i.id === payload.id)
      : undefined;
    const savedItem: InventoryItem = existingTarget
      ? {
          ...existingTarget,
          department: payload.department,
          brand: payload.brand,
          fullName: payload.fullName,
          flavor: payload.flavor,
          orderQty: payload.orderQty,
          notes: payload.notes,
          updatedAt: now,
        }
      : {
          id: sanitizeDocId(`sku-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, 'sku'),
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

    setState((prev) => ({
      ...prev,
      departments: prev.departments.includes(payload.department)
        ? prev.departments
        : [...prev.departments, payload.department],
      brands: prev.brands.includes(payload.brand) ? prev.brands : [...prev.brands, payload.brand],
      items: isNew
        ? [savedItem, ...prev.items]
        : prev.items.map((item) => (item.id === savedItem.id ? savedItem : item)),
    }));

    if (activeStoreId) {
      runCloudMutation(() => cloudSaveItem(activeStoreId, savedItem, isNew));
    }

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
    const cloudUpdates: Array<{ item: InventoryItem; orderQty: number }> = [];
    const revertUpdates: Array<{ item: InventoryItem; orderQty: number }> = [];

    const nextItems = state.items.map((item) => {
      const delta = addQtyById.get(item.id);
      if (!delta) return item;
      const newOrderQty = Math.min(9999, item.orderQty + delta);
      addedUnits += delta;
      cloudUpdates.push({ item, orderQty: newOrderQty });
      revertUpdates.push({ item, orderQty: item.orderQty });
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
      if (activeStoreId) {
        runCloudMutation(() => cloudBatchUpdateOrderQtys(activeStoreId, cloudUpdates));
      }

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
        if (activeStoreId && revertUpdates.length > 0) {
          runCloudMutation(() => cloudBatchUpdateOrderQtys(activeStoreId, revertUpdates));
        }
        showToast('Reverted Voice AI order update');
      },
    };
  };

  const handleAddDepartment = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const current = stateRef.current;
    const existingMatch = current.departments.find(
      (d) => d.toLowerCase() === clean.toLowerCase()
    );
    if (existingMatch) {
      setActiveView('inventory');
      setSelectedDepartment(existingMatch);
      setSelectedBrand('ALL');
      return;
    }
    setState((prev) => {
      if (prev.departments.some((d) => d.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return {
        ...prev,
        departments: [...prev.departments, clean],
      };
    });
    if (activeStoreId) {
      runCloudMutation(() => cloudAddDepartment(activeStoreId, clean));
    }
    setActiveView('inventory');
    setSelectedDepartment(clean);
    setSelectedBrand('ALL');
    showToast(`Added category "${clean}"`);
  };

  const handleRenameDepartment = (oldName: string, newName: string) => {
    const cleanNew = newName.trim();
    if (!cleanNew || cleanNew === oldName) return;
    const renamed = renameDepartmentInState(state.departments, state.items, oldName, cleanNew);
    const affectedItemIds = state.items
      .filter((i) => i.department === oldName)
      .map((i) => i.id);
    const oldCustomSubcats = state.customSubcategories[oldName] ?? [];

    setState((prev) => {
      const nextSubcats = { ...prev.customSubcategories };
      if (nextSubcats[oldName]) {
        nextSubcats[cleanNew] = nextSubcats[oldName];
        delete nextSubcats[oldName];
      }
      return {
        ...prev,
        departments: renamed.departments,
        items: renamed.items,
        customSubcategories: nextSubcats,
      };
    });
    if (activeStoreId) {
      runCloudMutation(() =>
        cloudRenameDepartment(
          activeStoreId,
          oldName,
          cleanNew,
          renamed.departments,
          affectedItemIds,
          oldCustomSubcats
        )
      );
    }
    if (selectedDepartment === oldName) {
      setSelectedDepartment(cleanNew);
    }
    if (orderDepartmentFilter === oldName) {
      setOrderDepartmentFilter(cleanNew);
    }
    showToast(`Renamed "${oldName}" to "${cleanNew}"`);
  };

  const handleImportSheet = (
    parsed: ParsedSheetResult,
    mode: 'replace_all' | 'replace_tab' | 'merge',
    targetDepartment?: string
  ) => {
    const previousItems = state.items;
    const merged = mergeImportedCatalog(state, parsed, mode, targetDepartment);
    const nextState: PersistedInventoryState = {
      ...state,
      departments: merged.departments,
      brands: merged.brands,
      items: merged.items,
      customSubcategories: mode === 'replace_all' ? {} : state.customSubcategories,
    };

    setState(nextState);
    if (activeStoreId) {
      runCloudMutation(() =>
        cloudReplaceOrMergeCatalog(activeStoreId, nextState, previousItems, false)
      );
    }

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
    const cloudUpdates: Array<{ item: InventoryItem; orderQty: number }> = [];

    const nextItems = state.items.map((item) => {
      const qty = qtyById.get(item.id) ?? qtyByName.get(item.fullName.toLowerCase());
      if (!qty) return item;
      const nextOrderQty = Math.min(100000, item.orderQty + qty);
      cloudUpdates.push({ item, orderQty: nextOrderQty });
      return { ...item, orderQty: nextOrderQty, updatedAt: now };
    });

    setState((prev) => ({
      ...prev,
      items: nextItems,
    }));
    if (activeStoreId && cloudUpdates.length > 0) {
      runCloudMutation(() => cloudBatchUpdateOrderQtys(activeStoreId, cloudUpdates));
    }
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
      if (activeStoreId) {
        runCloudMutation(() => cloudDeleteItem(activeStoreId, target.id));
      }
      showToast(`Deleted ${target.fullName}`);
    } else if (confirmDialog.type === 'delete_department') {
      const dept = confirmDialog.department;
      const nextDepartments = state.departments.filter((d) => d !== dept);
      const deletedItemIds = state.items.filter((i) => i.department === dept).map((i) => i.id);
      const deletedCustomSubcats = state.customSubcategories[dept] ?? [];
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
      if (activeStoreId) {
        runCloudMutation(() =>
          cloudDeleteDepartment(
            activeStoreId,
            dept,
            nextDepartments,
            deletedItemIds,
            deletedCustomSubcats
          )
        );
      }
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
        const receivedUpdates = record.items
          .map((line) => {
            const updated = updatedItems.find((i) => i.id === line.itemId);
            return updated ? { item: updated, onHand: updated.onHand } : null;
          })
          .filter((entry): entry is { item: InventoryItem; onHand: number } => entry !== null);
        setState((prev) => ({
          ...prev,
          items: updatedItems,
          history: [record, ...prev.history],
        }));
        if (activeStoreId) {
          runCloudMutation(() => cloudCompleteOrder(activeStoreId, record, receivedUpdates));
        }
        setPoNote('');
        setOrderDepartmentFilter('ALL');
        showToast(`Logged order (${record.totalUnits} units) to Order History`);
      }
    } else if (confirmDialog.type === 'clear_orders') {
      const scope = confirmDialog.departmentScope;
      const now = new Date().toISOString();
      const clearedUpdates = state.items
        .filter((item) => item.orderQty > 0 && (scope === 'ALL' || item.department === scope))
        .map((item) => ({ item, orderQty: 0 }));
      setState((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.orderQty > 0 && (scope === 'ALL' || item.department === scope)
            ? { ...item, orderQty: 0, updatedAt: now }
            : item
        ),
      }));
      if (activeStoreId && clearedUpdates.length > 0) {
        runCloudMutation(() => cloudBatchUpdateOrderQtys(activeStoreId, clearedUpdates));
      }
      showToast(
        scope === 'ALL'
          ? 'Cleared all queued order quantities'
          : `Cleared ${scope} order quantities`
      );
    } else if (confirmDialog.type === 'reset_seed') {
      if (!isStoreOwner || !activeStoreId) {
        setConfirmDialog(null);
        return;
      }
      const previousItems = state.items;
      const seed = createSeedState();
      setState(seed);
      runCloudMutation(() => cloudReplaceOrMergeCatalog(activeStoreId, seed, previousItems, true));
      setSelectedDepartment('VAPES');
      setSelectedBrand('ALL');
      setOrderDepartmentFilter('ALL');
      setShowOnlyOrdered(false);
      setSearchQuery('');
      setPoNote('');
      showToast('Reset to original store catalog');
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

  if (!authReady || (user && (!invitesReady || !cloudSynced))) {
    return (
      <div className="min-h-screen relative text-slate-900 isolate flex items-center justify-center p-6">
        <div className="liquid-glass-backdrop -z-10" aria-hidden="true" />
        <div className="w-full max-w-sm ios-glass-panel border rounded-3xl p-8 text-center shadow-xl space-y-4">
          <div className="flex justify-center">
            <BrandLogo size="md" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-bold tracking-[-0.02em] text-slate-900" style={{ fontFamily: 'var(--font-display)' }}>
              <span>Stock</span>
              <span className="text-indigo-600">Sheet</span>
            </h1>
            <p className="text-sm text-slate-600">
              {!authReady
                ? 'Connecting to cloud sync...'
                : !invitesReady
                  ? 'Checking store team access...'
                  : 'Loading live store order list...'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen relative text-slate-900 isolate flex items-center justify-center p-6">
        <div className="liquid-glass-backdrop -z-10" aria-hidden="true" />
        <div className="glass-sheet-enter w-full max-w-md ios-glass-panel border rounded-3xl p-7 sm:p-8 shadow-xl space-y-6 text-center">
          <div className="flex justify-center">
            <BrandLogo size="lg" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-slate-900" style={{ fontFamily: 'var(--font-display)' }}>
              Sign in to <span>Stock</span>
              <span className="text-indigo-600">Sheet</span>
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in with your own Google account. Store owners can add team members by email inside Store Team so everyone shares the same live order list without sharing passwords.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="px-4 py-3 text-xs font-medium text-rose-800 bg-rose-50/90 border border-rose-200/80 rounded-2xl text-left"
            >
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => {
              clearAuthError();
              void signInWithGoogle();
            }}
            className="w-full inline-flex items-center justify-center gap-2.5 px-5 min-h-[48px] text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-2xl shadow-md transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Cloud className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>

          <p className="text-xs text-slate-500">
            Invited store members connect to the store&apos;s live order list automatically after signing in with their own Google account.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div id="top" className="min-h-screen relative text-slate-900 isolate">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-indigo-600 focus:text-white focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      {/* Fixed Soft Daylight Atmospheric Glass Backdrop */}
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
          isStoreOwner={isStoreOwner}
          teamCount={isStoreOwner ? outgoingInvites.length : incomingInvites.length}
          onOpenTeam={() => setTeamModalOpen(true)}
        />

        <div className="flex-1 min-w-0 flex flex-col pb-16 lg:pb-0">
          <TopBar
            activeView={activeView}
            selectedDepartment={selectedDepartment}
            selectedBrand={selectedBrand}
            user={user}
            authReady={authReady}
            signingIn={signingIn}
            activeStoreLabel={activeStoreLabel}
            isSharedStore={!isStoreOwner}
            teamCount={isStoreOwner ? outgoingInvites.length : incomingInvites.length}
            onSignIn={() => {
              void signInWithGoogle().then((ok) => {
                if (ok) showToast('Signed in — syncing live across all devices');
              });
            }}
            onSignOut={() => {
              void signOutUser().then(() => {
                showToast('Signed out of cloud sync');
              });
            }}
            onSyncNow={() => {
              const sync = cloudSyncRef.current;
              if (!sync) return;
              void sync.forceSyncNow().then(() => {
                showToast('Synced latest orders from cloud');
              });
            }}
            onOpenTeam={() => setTeamModalOpen(true)}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onOpenVoiceAssistant={() => setVoiceModalOpen(true)}
            onOpenImport={() => setImportModalOpen(true)}
            onOpenAddItem={() => {
              setEditingItem(null);
              setItemModalPreset(null);
              setItemModalOpen(true);
            }}
          />

          <main id="main-content" className="flex-1 min-w-0 flex">
            {activeView === 'inventory' && (
              <>
                <div className="flex-1 min-w-0 p-3.5 sm:p-5 pb-32 lg:pb-20 space-y-4">
                  {/* Liquid Glass Search + Filter + Export Toolbar */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!searchQuery.trim()) {
                          mainSearchInputRef.current?.focus();
                          return;
                        }
                        if (showOnlyOrdered && visibleItems.length === 0) {
                          setShowOnlyOrdered(false);
                        }
                        mainSearchInputRef.current?.blur();
                        window.requestAnimationFrame(() => {
                          searchResultsAnchorRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start',
                          });
                        });
                      }}
                      className="flex items-center gap-2 flex-1 min-w-0"
                    >
                      <div className="relative flex-1 min-w-0">
                        <Search
                          className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          ref={mainSearchInputRef}
                          type="search"
                          enterKeyHint="search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search all products, brands, or flavors..."
                          aria-label="Search all products to order"
                          className="w-full pl-10 pr-9 min-h-[44px] sm:min-h-[40px] text-base sm:text-sm ios-glass-input rounded-full text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        {searchQuery && (
                          <button
                            type="button"
                            data-glass="plain"
                            onClick={() => {
                              setSearchQuery('');
                              mainSearchInputRef.current?.focus();
                            }}
                            aria-label="Clear search query"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 inline-flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-full"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <button
                        type="submit"
                        aria-label="Search all products"
                        className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-white bg-indigo-600/86 hover:bg-indigo-700/95 rounded-full ring-1 ring-white/40 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                      >
                        <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Search</span>
                      </button>
                    </form>

                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                      <div
                        role="tablist"
                        aria-label="Filter catalog items"
                        className="inline-flex items-center p-1 liquid-glass-segmented rounded-full"
                      >
                        <button
                          type="button"
                          role="tab"
                          data-glass="plain"
                          aria-selected={!showOnlyOrdered}
                          onClick={() => setShowOnlyOrdered(false)}
                          className={`px-3.5 min-h-[34px] sm:min-h-[30px] text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                            !showOnlyOrdered
                              ? 'liquid-glass-dock-active text-slate-950'
                              : 'text-slate-700 hover:text-slate-950'
                          }`}
                        >
                          All Items
                        </button>
                        <button
                          type="button"
                          role="tab"
                          data-glass="plain"
                          aria-selected={showOnlyOrdered}
                          onClick={() => setShowOnlyOrdered(true)}
                          className={`px-3.5 min-h-[34px] sm:min-h-[30px] text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                            showOnlyOrdered
                              ? 'liquid-glass-dock-active text-rose-700'
                              : 'text-slate-700 hover:text-slate-950'
                          }`}
                        >
                          In Order List
                        </button>
                      </div>

                      <div className="hidden sm:flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleExportCsv('order_only', selectedDepartment)}
                          className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-semibold text-slate-800 liquid-glass-btn border rounded-full transition-colors whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Order CSV</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleExportWorkbook}
                          className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-semibold text-emerald-950 bg-emerald-200/45 hover:bg-emerald-200/65 border border-white/80 rounded-full transition-colors whitespace-nowrap"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Export .xlsx</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Compact Side-by-Side Equal-Size Category Buttons (collapsed while searching so results appear immediately at the top) */}
                  {!isMainSearching && (
                    <CatalogFilterDropdowns
                      departments={state.departments}
                      selectedDepartment={selectedDepartment}
                      onSelectDepartment={handleSelectDepartment}
                    />
                  )}

                  <div ref={searchResultsAnchorRef} className="scroll-mt-16 space-y-3">
                    <OrderCatalogGrid
                      items={visibleItems}
                      departments={state.departments}
                      customSubcategories={state.customSubcategories}
                      selectedDepartment={selectedDepartment}
                      selectedBrand={selectedBrand}
                      searchQuery={searchQuery}
                      showOnlyOrdered={showOnlyOrdered}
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
        onQuickSearch={() => {
          setActiveView('inventory');
          window.scrollTo({ top: 0, behavior: 'smooth' });
          window.setTimeout(() => {
            mainSearchInputRef.current?.focus();
          }, 120);
        }}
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
          setSearchQuery('');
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

      <StoreTeamModal
        open={teamModalOpen}
        user={user}
        activeStoreId={activeStoreId ?? user.uid}
        activeStoreOwnerName={activeStoreOwnerName}
        isStoreOwner={isStoreOwner}
        outgoingInvites={outgoingInvites}
        incomingInvites={incomingInvites}
        onClose={() => setTeamModalOpen(false)}
        onInviteMember={async (email, name) => {
          await inviteStoreMember(user, email, name);
          showToast(`Added ${email} to your Store Team`);
        }}
        onRemoveMember={async (invite) => {
          await removeStoreMember(user.uid, invite);
          showToast(`Removed ${invite.memberEmail} from your Store Team`);
        }}
        onSwitchStore={(nextStoreId) => {
          setPreferredStoreId(nextStoreId);
          savePreferredStoreId(user.uid, nextStoreId);
          setTeamModalOpen(false);
        }}
        onLeaveSharedStore={async (invite) => {
          await leaveSharedStore(user.uid, invite);
          setPreferredStoreId(user.uid);
          savePreferredStoreId(user.uid, user.uid);
          setTeamModalOpen(false);
          showToast(`Left ${invite.ownerName}'s store`);
        }}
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
