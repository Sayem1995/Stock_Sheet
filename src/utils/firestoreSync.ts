import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QuerySnapshot,
  type WriteBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { InventoryItem, OrderRecord, OrderRecordItem } from '../types/inventory';
import type { PersistedInventoryState } from './storage';

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  firebaseConfig.projectId
)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;

const MAX_DEPARTMENTS = 50;
const MAX_BRANDS = 300;
// Keep batch sizes strictly below Firestore's 20-document-lookup security rules limit:
// - items/subcategories rules use 2 lookups per write (exists/get or existsAfter/getAfter) -> 8 * 2 = 16 <= 20
// - order lines rules use 4 lookups per write -> 4 * 4 = 16 <= 20
const MAX_ITEM_BATCH_OPS = 8;
const MAX_LINE_BATCH_OPS = 4;
const BATCH_CONCURRENCY = 8;
const REALTIME_HEARTBEAT_MS = 2000;
const RECENT_QTY_GRACE_MS = 3000;
const REST_TIMEOUT_MS = 3500;
const SDK_TIMEOUT_MS = 4500;

function shortHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Guarantees document IDs strictly adhere to blueprint pattern ^[a-zA-Z0-9_\-]+$ and length 1..128.
 */
export function sanitizeDocId(raw: string, prefix = 'id'): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) {
    return `${prefix}-${shortHash(raw || Date.now().toString())}`;
  }
  if (cleaned.length <= 120) {
    return cleaned;
  }
  return `${cleaned.slice(0, 108)}-${shortHash(raw)}`;
}

function clampNonEmptyString(value: string, maxLen: number, fallback: string): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.length <= maxLen ? trimmed : trimmed.slice(0, maxLen);
}

function clampString(value: string | undefined, maxLen: number): string {
  const trimmed = (value ?? '').trim();
  return trimmed.length <= maxLen ? trimmed : trimmed.slice(0, maxLen);
}

function clampInt(value: number, minVal: number, maxVal: number): number {
  if (!Number.isFinite(value)) return minVal;
  return Math.max(minVal, Math.min(maxVal, Math.floor(value)));
}

function sanitizeDepartments(departments: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dept of departments) {
    const clean = clampNonEmptyString(dept, 120, '');
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= MAX_DEPARTMENTS) break;
    }
  }
  return out;
}

function sanitizeBrands(brands: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const brand of brands) {
    const clean = clampNonEmptyString(brand, 120, '');
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= MAX_BRANDS) break;
    }
  }
  return out;
}

export function makeSubcategoryDocId(department: string, name: string): string {
  return sanitizeDocId(`sub-${department}-${name}`, 'sub');
}

function toIsoTimestamp(value: unknown, fallback: string): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return fallback;
}

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (typeof value === 'object' && value !== null) {
    if ('toMillis' in value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
      const ms = (value as { toMillis: () => number }).toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if ('seconds' in value && typeof (value as { seconds?: unknown }).seconds === 'number') {
      const seconds = (value as { seconds: number }).seconds;
      const nanos =
        'nanoseconds' in value && typeof (value as { nanoseconds?: unknown }).nanoseconds === 'number'
          ? (value as { nanoseconds: number }).nanoseconds
          : 0;
      return seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error('firestore-timeout'));
    }, ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isFirestoreInternalAssertionError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? '');
  return (
    message.includes('INTERNAL ASSERTION FAILED') ||
    message.includes('ID: ca9') ||
    message.includes('ID: b815')
  );
}

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
  updateTime?: string;
}

function restString(fields: Record<string, FirestoreRestValue> | undefined, key: string, fallback = ''): string {
  const v = fields?.[key]?.stringValue;
  return typeof v === 'string' ? v : fallback;
}

function restInt(fields: Record<string, FirestoreRestValue> | undefined, key: string, fallback = 0): number {
  const raw = fields?.[key];
  if (!raw) return fallback;
  if (typeof raw.integerValue === 'string') {
    const n = Number.parseInt(raw.integerValue, 10);
    return Number.isFinite(n) ? n : fallback;
  }
  if (typeof raw.doubleValue === 'number' && Number.isFinite(raw.doubleValue)) {
    return Math.floor(raw.doubleValue);
  }
  return fallback;
}

function restStringArray(fields: Record<string, FirestoreRestValue> | undefined, key: string): string[] {
  const vals = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(vals)) return [];
  const out: string[] = [];
  for (const v of vals) {
    if (typeof v?.stringValue === 'string') out.push(v.stringValue);
  }
  return out;
}

function restDocId(docName: string | undefined): string {
  if (!docName) return '';
  const idx = docName.lastIndexOf('/');
  return idx >= 0 ? docName.slice(idx + 1) : docName;
}

async function fetchWithAbort(url: string, init: RequestInit, timeoutMs = REST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, cache: 'no-store', signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchStoreDocViaRest(
  uid: string,
  idToken: string
): Promise<{ exists: boolean; departments: string[]; brands: string[]; updatedAtMs: number } | null> {
  const url = `${FIRESTORE_REST_BASE}/stores/${encodeURIComponent(uid)}`;
  const res = await fetchWithAbort(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) {
    return { exists: false, departments: [], brands: [], updatedAtMs: 0 };
  }
  if (!res.ok) return null;
  const docJson = (await res.json()) as FirestoreRestDoc;
  const fields = docJson.fields;
  const tsRaw = fields?.updatedAt?.timestampValue || docJson.updateTime || '';
  const updatedAtMs = tsRaw ? Date.parse(tsRaw) || 0 : 0;
  return {
    exists: true,
    departments: restStringArray(fields, 'departments'),
    brands: restStringArray(fields, 'brands'),
    updatedAtMs,
  };
}

async function fetchLiveOrderViaRest(
  uid: string,
  idToken: string
): Promise<{ exists: boolean; quantities: Record<string, number>; updatedAtMs: number } | null> {
  const url = `${FIRESTORE_REST_BASE}/stores/${encodeURIComponent(uid)}/liveOrder/current`;
  const res = await fetchWithAbort(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) {
    return { exists: false, quantities: {}, updatedAtMs: 0 };
  }
  if (!res.ok) return null;
  const docJson = (await res.json()) as FirestoreRestDoc;
  const fields = docJson.fields;
  const tsRaw = fields?.updatedAt?.timestampValue || docJson.updateTime || '';
  const updatedAtMs = tsRaw ? Date.parse(tsRaw) || 0 : 0;
  const rawMap = fields?.quantities?.mapValue?.fields;
  const quantities: Record<string, number> = {};
  if (rawMap && typeof rawMap === 'object') {
    for (const [k, v] of Object.entries(rawMap)) {
      const qty =
        typeof v?.integerValue === 'string'
          ? Number.parseInt(v.integerValue, 10)
          : typeof v?.doubleValue === 'number'
            ? Math.floor(v.doubleValue)
            : 0;
      if (Number.isFinite(qty) && qty > 0) {
        quantities[k] = clampInt(qty, 0, 100000);
      }
    }
  }
  return { exists: true, quantities, updatedAtMs };
}

function parseLiveOrderMapFromSdk(data: DocumentData | undefined): Record<string, number> {
  const raw = data?.quantities;
  const out: Record<string, number> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k] = clampInt(v, 0, 100000);
      }
    }
  }
  return out;
}

function buildQuantitiesMapFromItems(items: InventoryItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  let count = 0;
  for (const item of items) {
    const qty = clampInt(item.orderQty, 0, 100000);
    if (qty > 0) {
      out[sanitizeDocId(item.id, 'sku')] = qty;
      count++;
      if (count >= 1000) break;
    }
  }
  return out;
}

async function runWriteWithSocketRecovery<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await withTimeout(fn(), 12_000);
  } catch (err) {
    if (
      (err instanceof Error && err.message === 'firestore-timeout') ||
      isOfflineOrUnavailableError(err)
    ) {
      await new Promise((resolve) => window.setTimeout(resolve, 500));
      return await fn();
    }
    throw err;
  }
}

const knownLiveOrderExistsByUid = new Set<string>();

async function ensureLiveOrderExists(uid: string): Promise<boolean> {
  if (knownLiveOrderExistsByUid.has(uid)) return true;
  const liveOrderRef = doc(db, 'stores', uid, 'liveOrder', 'current');
  try {
    const snap = await withTimeout(getDoc(liveOrderRef), SDK_TIMEOUT_MS);
    if (snap.exists()) {
      knownLiveOrderExistsByUid.add(uid);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function upsertLiveOrderQuantities(
  uid: string,
  changes: Record<string, number>
): Promise<void> {
  const entries = Object.entries(changes);
  if (entries.length === 0) return;

  const liveOrderPath = `stores/${uid}/liveOrder/current`;
  const liveOrderRef = doc(db, 'stores', uid, 'liveOrder', 'current');
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  const positiveOnly: Record<string, number> = {};
  for (const [rawId, rawQty] of entries) {
    const safeId = sanitizeDocId(rawId, 'sku');
    const safeQty = clampInt(rawQty, 0, 100000);
    if (safeQty > 0) {
      patch[`quantities.${safeId}`] = safeQty;
      positiveOnly[safeId] = safeQty;
    } else {
      patch[`quantities.${safeId}`] = deleteField();
    }
  }

  const exists = await ensureLiveOrderExists(uid);
  if (!exists) {
    try {
      await runWriteWithSocketRecovery(() =>
        setDoc(liveOrderRef, {
          ownerId: uid,
          quantities: positiveOnly,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      knownLiveOrderExistsByUid.add(uid);
      return;
    } catch (createErr) {
      handleFirestoreError(createErr, OperationType.CREATE, liveOrderPath);
    }
  }

  try {
    await runWriteWithSocketRecovery(() => updateDoc(liveOrderRef, patch));
  } catch (error) {
    if (isUpdateMissingDocError(error)) {
      knownLiveOrderExistsByUid.delete(uid);
      try {
        await runWriteWithSocketRecovery(() =>
          setDoc(liveOrderRef, {
            ownerId: uid,
            quantities: positiveOnly,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
        knownLiveOrderExistsByUid.add(uid);
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, liveOrderPath);
      }
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, liveOrderPath);
  }
}

async function replaceLiveOrderQuantities(
  uid: string,
  quantities: Record<string, number>
): Promise<void> {
  const liveOrderPath = `stores/${uid}/liveOrder/current`;
  const liveOrderRef = doc(db, 'stores', uid, 'liveOrder', 'current');
  const cleaned: Record<string, number> = {};
  let count = 0;
  for (const [rawId, rawQty] of Object.entries(quantities)) {
    const safeQty = clampInt(rawQty, 0, 100000);
    if (safeQty > 0) {
      cleaned[sanitizeDocId(rawId, 'sku')] = safeQty;
      count++;
      if (count >= 1000) break;
    }
  }

  const exists = await ensureLiveOrderExists(uid);
  if (!exists) {
    try {
      await runWriteWithSocketRecovery(() =>
        setDoc(liveOrderRef, {
          ownerId: uid,
          quantities: cleaned,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      knownLiveOrderExistsByUid.add(uid);
      return;
    } catch (createErr) {
      handleFirestoreError(createErr, OperationType.CREATE, liveOrderPath);
    }
  }

  try {
    await runWriteWithSocketRecovery(() =>
      updateDoc(liveOrderRef, {
        quantities: cleaned,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    if (isUpdateMissingDocError(error)) {
      knownLiveOrderExistsByUid.delete(uid);
      try {
        await runWriteWithSocketRecovery(() =>
          setDoc(liveOrderRef, {
            ownerId: uid,
            quantities: cleaned,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
        knownLiveOrderExistsByUid.add(uid);
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, liveOrderPath);
      }
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, liveOrderPath);
  }
}

async function runOwnerQueryViaRest(
  parentPath: string,
  collectionId: string,
  uid: string,
  idToken: string
): Promise<FirestoreRestDoc[] | null> {
  const url = `${FIRESTORE_REST_BASE}/${parentPath}:runQuery`;
  const res = await fetchWithAbort(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerId' },
              op: 'EQUAL',
              value: { stringValue: uid },
            },
          },
        },
      }),
    },
    REST_TIMEOUT_MS + 2500
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as Array<{ document?: FirestoreRestDoc }>;
  if (!Array.isArray(rows)) return null;
  const docs: FirestoreRestDoc[] = [];
  for (const row of rows) {
    if (row && row.document) docs.push(row.document);
  }
  return docs;
}

function mapRestItems(uid: string, docs: FirestoreRestDoc[]): InventoryItem[] {
  const fallbackIso = new Date().toISOString();
  const nowMs = Date.now();
  return docs.map((d) => {
    const id = restDocId(d.name);
    const fields = d.fields;
    const rawNotes = restString(fields, 'notes', '').trim();
    const serverOrderQty = restInt(fields, 'orderQty', 0);
    const key = qtyKey(uid, id);
    const optimisticQty = inFlightQtyByKey.get(key);
    let resolvedOrderQty = serverOrderQty;

    if (optimisticQty !== undefined) {
      resolvedOrderQty = optimisticQty;
    } else {
      const recent = recentQtyWriteByKey.get(key);
      if (recent) {
        if (serverOrderQty === recent.qty || nowMs >= recent.expiresAt) {
          recentQtyWriteByKey.delete(key);
        } else {
          resolvedOrderQty = recent.qty;
        }
      }
    }

    const fullName = restString(fields, 'fullName', id);
    return {
      id,
      department: restString(fields, 'department', 'VAPES'),
      brand: restString(fields, 'brand', 'General'),
      fullName,
      flavor: restString(fields, 'flavor', fullName),
      onHand: restInt(fields, 'onHand', 0),
      parLevel: restInt(fields, 'parLevel', 0),
      orderQty: resolvedOrderQty,
      notes: rawNotes || undefined,
      updatedAt: fields?.updatedAt?.timestampValue || d.updateTime || fallbackIso,
    };
  });
}

function mapRestSubcategories(docs: FirestoreRestDoc[]): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const d of docs) {
    const dept = restString(d.fields, 'department', '');
    const name = restString(d.fields, 'name', '');
    if (!dept || !name) continue;
    if (!map[dept]) map[dept] = [];
    if (!map[dept].includes(name)) map[dept].push(name);
  }
  return map;
}

function mapRestOrderMeta(docs: FirestoreRestDoc[]): Array<Omit<OrderRecord, 'items'>> {
  const fallbackIso = new Date().toISOString();
  return docs.map((d) => ({
    id: restDocId(d.name),
    receivedAt: restString(d.fields, 'receivedAt', fallbackIso),
    note: restString(d.fields, 'note', ''),
    totalLines: restInt(d.fields, 'totalLines', 0),
    totalUnits: restInt(d.fields, 'totalUnits', 0),
  }));
}

function mapRestOrderLines(docs: FirestoreRestDoc[]): OrderRecordItem[] {
  return docs.map((d) => ({
    itemId: restString(d.fields, 'itemId', restDocId(d.name)),
    department: restString(d.fields, 'department', 'VAPES'),
    brand: restString(d.fields, 'brand', 'General'),
    fullName: restString(d.fields, 'fullName', ''),
    flavor: restString(d.fields, 'flavor', ''),
    quantity: restInt(d.fields, 'quantity', 1),
  }));
}

function isNotFoundFirestoreError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code?: unknown }).code);
    return code === 'not-found' || code.endsWith('/not-found');
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return msg.includes('no document to update') || msg.includes('not-found');
  }
  return false;
}

function isPermissionDeniedFirestoreError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code?: unknown }).code);
    return code === 'permission-denied' || code.endsWith('/permission-denied');
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes('permission-denied') ||
      msg.includes('missing or insufficient permissions')
    );
  }
  return false;
}

/**
 * Firestore evaluates `allow update` rules (which read `resource.data`) BEFORE
 * returning `not-found` when `updateDoc()` targets a document that doesn't exist yet.
 * That yields `permission-denied` instead of `not-found`. Falling back to `setDoc()`
 * still enforces `allow create` rules server-side.
 */
function isUpdateMissingDocError(error: unknown): boolean {
  return isNotFoundFirestoreError(error) || isPermissionDeniedFirestoreError(error);
}

export function isOfflineOrUnavailableError(error: unknown): boolean {
  if (isFirestoreInternalAssertionError(error)) {
    return true;
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code?: unknown }).code).toLowerCase();
    if (
      code === 'unavailable' ||
      code.endsWith('/unavailable') ||
      code === 'deadline-exceeded' ||
      code.endsWith('/deadline-exceeded') ||
      code === 'cancelled' ||
      code.endsWith('/cancelled') ||
      code === 'aborted' ||
      code.endsWith('/aborted') ||
      code === 'internal' ||
      code.endsWith('/internal') ||
      code === 'unauthenticated' ||
      code.endsWith('/unauthenticated')
    ) {
      return true;
    }
  }
  const msg = (
    error instanceof Error ? error.message : typeof error === 'string' ? error : String(error ?? '')
  ).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('deadline exceeded') ||
    msg.includes('firestore-timeout') ||
    msg.includes('timeout') ||
    msg.includes('abort') ||
    msg.includes('cancelled') ||
    msg.includes('canceled') ||
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('network') ||
    msg.includes('fetch failed') ||
    msg.includes('socket') ||
    msg.includes('connection')
  );
}

const activeSeedByUid = new Map<string, Promise<void>>();

async function waitForPendingSeed(uid: string): Promise<void> {
  const pending = activeSeedByUid.get(uid);
  if (pending) {
    try {
      await pending;
    } catch {
      // Seed errors are already reported via onSyncError; let subsequent writes attempt cleanly
    }
  }
}

// Track latest local optimistic writes so concurrent snapshots/heartbeats
// never revert or erase newly added categories, subcategories, items, or order quantities.
const inFlightQtyByKey = new Map<string, number>();
const recentQtyWriteByKey = new Map<string, { qty: number; expiresAt: number }>();
const pendingQtyTaskByKey = new Map<string, { item: InventoryItem; qty: number }>();
const runningQtyWorkerKeys = new Set<string>();

const inFlightAddedDeptsByUid = new Map<string, Set<string>>();
const inFlightAddedBrandsByUid = new Map<string, Set<string>>();
const inFlightAddedSubcatsByUid = new Map<string, Map<string, Set<string>>>();
const inFlightAddedItemsByUid = new Map<string, Map<string, InventoryItem>>();
const mutationEpochByUid = new Map<string, number>();

function getMutationEpoch(uid: string): number {
  return mutationEpochByUid.get(uid) ?? 0;
}

function bumpMutationEpoch(uid: string): void {
  mutationEpochByUid.set(uid, getMutationEpoch(uid) + 1);
}

function addInFlightDept(uid: string, dept: string) {
  bumpMutationEpoch(uid);
  let set = inFlightAddedDeptsByUid.get(uid);
  if (!set) {
    set = new Set();
    inFlightAddedDeptsByUid.set(uid, set);
  }
  set.add(dept);
}

function removeInFlightDept(uid: string, dept: string) {
  inFlightAddedDeptsByUid.get(uid)?.delete(dept);
}

function addInFlightBrand(uid: string, brand: string) {
  bumpMutationEpoch(uid);
  let set = inFlightAddedBrandsByUid.get(uid);
  if (!set) {
    set = new Set();
    inFlightAddedBrandsByUid.set(uid, set);
  }
  set.add(brand);
}

function removeInFlightBrand(uid: string, brand: string) {
  inFlightAddedBrandsByUid.get(uid)?.delete(brand);
}

function addInFlightSubcat(uid: string, dept: string, name: string) {
  bumpMutationEpoch(uid);
  let byDept = inFlightAddedSubcatsByUid.get(uid);
  if (!byDept) {
    byDept = new Map();
    inFlightAddedSubcatsByUid.set(uid, byDept);
  }
  let set = byDept.get(dept);
  if (!set) {
    set = new Set();
    byDept.set(dept, set);
  }
  set.add(name);
}

function removeInFlightSubcat(uid: string, dept: string, name: string) {
  inFlightAddedSubcatsByUid.get(uid)?.get(dept)?.delete(name);
}

function addInFlightItem(uid: string, safeId: string, item: InventoryItem) {
  bumpMutationEpoch(uid);
  let map = inFlightAddedItemsByUid.get(uid);
  if (!map) {
    map = new Map();
    inFlightAddedItemsByUid.set(uid, map);
  }
  map.set(safeId, item);
}

function removeInFlightItem(uid: string, safeId: string) {
  inFlightAddedItemsByUid.get(uid)?.delete(safeId);
}

function clearInFlightDept(uid: string, dept: string) {
  bumpMutationEpoch(uid);
  inFlightAddedDeptsByUid.get(uid)?.delete(dept);
  inFlightAddedSubcatsByUid.get(uid)?.delete(dept);
}

function clearAllInFlightForUid(uid: string) {
  bumpMutationEpoch(uid);
  inFlightAddedDeptsByUid.delete(uid);
  inFlightAddedBrandsByUid.delete(uid);
  inFlightAddedSubcatsByUid.delete(uid);
  inFlightAddedItemsByUid.delete(uid);
}

function qtyKey(uid: string, safeId: string): string {
  return `${uid}::${safeId}`;
}

type BatchOp = (batch: WriteBatch) => void;

async function commitChunkedOps(
  ops: BatchOp[],
  pathForError: string,
  chunkSize = MAX_ITEM_BATCH_OPS
): Promise<void> {
  if (ops.length === 0) return;

  const chunks: BatchOp[][] = [];
  for (let i = 0; i < ops.length; i += chunkSize) {
    chunks.push(ops.slice(i, i + chunkSize));
  }

  try {
    for (let i = 0; i < chunks.length; i += BATCH_CONCURRENCY) {
      const wave = chunks.slice(i, i + BATCH_CONCURRENCY);
      await Promise.all(
        wave.map(async (chunk) => {
          const batch = writeBatch(db);
          for (const apply of chunk) {
            apply(batch);
          }
          await batch.commit();
        })
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, pathForError);
  }
}

/**
 * Stamps the parent store's `updatedAt` timestamp so any device whose WebChannel
 * stream stalled (e.g., iOS Safari after backgrounding) immediately detects the change
 * via a single-document server check and pulls fresh orders & items.
 */
async function touchStoreUpdatedAt(uid: string): Promise<void> {
  const storePath = `stores/${uid}`;
  try {
    await updateDoc(doc(db, 'stores', uid), {
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isNotFoundFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, storePath);
  }
}

function buildItemCreatePayload(uid: string, item: InventoryItem) {
  return {
    ownerId: uid,
    department: clampNonEmptyString(item.department, 120, 'OTHER / GENERAL'),
    brand: clampNonEmptyString(item.brand, 120, 'General'),
    fullName: clampNonEmptyString(item.fullName, 200, 'Unnamed Product'),
    flavor: clampNonEmptyString(item.flavor || item.fullName, 200, 'Unnamed Product'),
    onHand: clampInt(item.onHand, 0, 1000000),
    parLevel: clampInt(item.parLevel, 0, 1000000),
    orderQty: clampInt(item.orderQty, 0, 100000),
    notes: clampString(item.notes, 500),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function mapItemsSnapshot(
  uid: string,
  snapshot: QuerySnapshot<DocumentData>,
  fromServer = !snapshot.metadata.fromCache
): InventoryItem[] {
  const fallbackIso = new Date().toISOString();
  const nowMs = Date.now();
  return snapshot.docs.map((d) => {
    const data = d.data();
    const notes = typeof data.notes === 'string' && data.notes.trim() ? data.notes : undefined;
    const serverOrderQty = typeof data.orderQty === 'number' ? data.orderQty : 0;
    const key = qtyKey(uid, d.id);
    const optimisticQty = inFlightQtyByKey.get(key);
    let resolvedOrderQty = serverOrderQty;

    if (optimisticQty !== undefined) {
      resolvedOrderQty = optimisticQty;
    } else {
      const recent = recentQtyWriteByKey.get(key);
      if (recent) {
        if ((fromServer && serverOrderQty === recent.qty) || nowMs >= recent.expiresAt) {
          recentQtyWriteByKey.delete(key);
        } else {
          resolvedOrderQty = recent.qty;
        }
      }
    }

    return {
      id: d.id,
      department: typeof data.department === 'string' ? data.department : 'VAPES',
      brand: typeof data.brand === 'string' ? data.brand : 'General',
      fullName: typeof data.fullName === 'string' ? data.fullName : d.id,
      flavor: typeof data.flavor === 'string' ? data.flavor : String(data.fullName ?? d.id),
      onHand: typeof data.onHand === 'number' ? data.onHand : 0,
      parLevel: typeof data.parLevel === 'number' ? data.parLevel : 0,
      orderQty: resolvedOrderQty,
      notes,
      updatedAt: toIsoTimestamp(data.updatedAt, fallbackIso),
    };
  });
}

function mapSubcategoriesSnapshot(snapshot: QuerySnapshot<DocumentData>): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const d of snapshot.docs) {
    const data = d.data();
    const dept = typeof data.department === 'string' ? data.department : '';
    const name = typeof data.name === 'string' ? data.name : '';
    if (!dept || !name) continue;
    if (!map[dept]) map[dept] = [];
    if (!map[dept].includes(name)) map[dept].push(name);
  }
  return map;
}

function mapOrderMetaSnapshot(snapshot: QuerySnapshot<DocumentData>): Array<Omit<OrderRecord, 'items'>> {
  return snapshot.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      receivedAt: typeof data.receivedAt === 'string' ? data.receivedAt : new Date().toISOString(),
      note: typeof data.note === 'string' ? data.note : '',
      totalLines: typeof data.totalLines === 'number' ? data.totalLines : 0,
      totalUnits: typeof data.totalUnits === 'number' ? data.totalUnits : 0,
    };
  });
}

function mapOrderLinesSnapshot(snapshot: QuerySnapshot<DocumentData>): OrderRecordItem[] {
  return snapshot.docs.map((ld) => {
    const data = ld.data();
    return {
      itemId: typeof data.itemId === 'string' ? data.itemId : ld.id,
      department: typeof data.department === 'string' ? data.department : 'VAPES',
      brand: typeof data.brand === 'string' ? data.brand : 'General',
      fullName: typeof data.fullName === 'string' ? data.fullName : '',
      flavor: typeof data.flavor === 'string' ? data.flavor : '',
      quantity: typeof data.quantity === 'number' ? data.quantity : 1,
    };
  });
}


/**
 * Seeds a new or empty cloud workspace with the user's current catalog & order state.
 * Uses small parallel batches (<= 8 docs each) to stay safely under Firestore's
 * 20-lookup-per-batch security rule limit.
 */
async function seedStoreInFirestore(
  uid: string,
  initialState: PersistedInventoryState,
  storeAlreadyExists: boolean
): Promise<void> {
  const storePath = `stores/${uid}`;
  const storeRef = doc(db, 'stores', uid);
  const departments = sanitizeDepartments(initialState.departments);
  const brands = sanitizeBrands(initialState.brands);

  // Step 1: Ensure parent store doc exists before writing subcollection batches
  if (!storeAlreadyExists) {
    try {
      await setDoc(storeRef, {
        ownerId: uid,
        departments,
        brands,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, storePath);
    }
  } else {
    try {
      await updateDoc(storeRef, {
        departments,
        brands,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, storePath);
    }
  }

  // Step 2: Deduplicate sanitized IDs and write all items in rule-safe 8-doc parallel batches
  const itemOps: BatchOp[] = [];
  const seenItemIds = new Set<string>();
  for (const item of initialState.items) {
    const itemId = sanitizeDocId(item.id, 'sku');
    if (seenItemIds.has(itemId)) continue;
    seenItemIds.add(itemId);
    const itemRef = doc(db, 'stores', uid, 'items', itemId);
    itemOps.push((batch) => {
      batch.set(itemRef, buildItemCreatePayload(uid, item));
    });
  }
  await commitChunkedOps(itemOps, `${storePath}/items`, MAX_ITEM_BATCH_OPS);

  // Step 3: Write custom subcategories
  const subOps: BatchOp[] = [];
  const seenSubIds = new Set<string>();
  for (const [dept, subcats] of Object.entries(initialState.customSubcategories)) {
    for (const subName of subcats) {
      const cleanDept = clampNonEmptyString(dept, 120, '');
      const cleanName = clampNonEmptyString(subName, 120, '');
      if (!cleanDept || !cleanName) continue;
      const subId = makeSubcategoryDocId(cleanDept, cleanName);
      if (seenSubIds.has(subId)) continue;
      seenSubIds.add(subId);
      const subRef = doc(db, 'stores', uid, 'subcategories', subId);
      subOps.push((batch) => {
        batch.set(subRef, {
          ownerId: uid,
          department: cleanDept,
          name: cleanName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }
  }
  await commitChunkedOps(subOps, `${storePath}/subcategories`, MAX_ITEM_BATCH_OPS);

  // Step 4: Seed existing order history records safely
  for (const rec of initialState.history) {
    if (!rec.items || rec.items.length === 0) continue;
    await cloudWriteOrderRecordOnly(uid, rec);
  }

  await replaceLiveOrderQuantities(uid, buildQuantitiesMapFromItems(initialState.items));
  await touchStoreUpdatedAt(uid);
}

async function cloudWriteOrderRecordOnly(uid: string, record: OrderRecord): Promise<void> {
  const orderId = sanitizeDocId(record.id, 'ord');
  const orderPath = `stores/${uid}/orders/${orderId}`;
  const orderRef = doc(db, 'stores', uid, 'orders', orderId);

  // Create parent order doc first so every chunk of lines satisfies existsAfter/getAfter
  try {
    await setDoc(orderRef, {
      ownerId: uid,
      receivedAt: clampNonEmptyString(record.receivedAt, 64, new Date().toISOString()),
      note: clampString(record.note, 300),
      totalLines: clampInt(record.totalLines || record.items.length, 1, 5000),
      totalUnits: clampInt(record.totalUnits, 1, 1000000),
      status: 'logged',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, orderPath);
  }

  const lineOps: BatchOp[] = record.items.map((line, idx) => {
    const lineId = sanitizeDocId(`line-${idx + 1}-${line.itemId}`, 'line');
    const lineRef = doc(db, 'stores', uid, 'orders', orderId, 'lines', lineId);
    return (batch) => {
      batch.set(lineRef, {
        ownerId: uid,
        orderId,
        itemId: sanitizeDocId(line.itemId, 'sku'),
        department: clampNonEmptyString(line.department, 120, 'OTHER / GENERAL'),
        brand: clampNonEmptyString(line.brand, 120, 'General'),
        fullName: clampNonEmptyString(line.fullName, 200, 'Unnamed Product'),
        flavor: clampNonEmptyString(line.flavor || line.fullName, 200, 'Unnamed Product'),
        quantity: clampInt(line.quantity, 1, 100000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    };
  });

  await commitChunkedOps(lineOps, `${orderPath}/lines`, MAX_LINE_BATCH_OPS);
}

export interface StoreRealtimeCallbacks {
  onStateSync: (nextState: PersistedInventoryState) => void;
  onSyncReady?: () => void;
  onSyncError?: (error: Error) => void;
}

export interface CloudStoreSubscription {
  unsubscribe: () => void;
  forceSyncNow: () => Promise<void>;
}

/**
 * Subscribes in real time to the authenticated user's Firestore store workspace.
 * Combines live onSnapshot listeners with a single-document server heartbeat &
 * foreground/focus refresh so orders and catalog edits sync reliably across all
 * devices (including iPhone Safari and mobile networks where WebChannel streams stall).
 */
export interface CloudStoreSubscribeOptions {
  allowSeed?: boolean;
}

export function subscribeToCloudStore(
  uid: string,
  initialLocalState: PersistedInventoryState,
  callbacks: StoreRealtimeCallbacks,
  options?: CloudStoreSubscribeOptions
): CloudStoreSubscription {
  const allowSeed = options?.allowSeed ?? true;
  let cancelled = false;
  const unsubscribers: Array<() => void> = [];

  let departments: string[] = initialLocalState.departments;
  let brands: string[] = initialLocalState.brands;
  let items: InventoryItem[] = initialLocalState.items;
  let customSubcategories: Record<string, string[]> = initialLocalState.customSubcategories;
  let orderMetaList: Array<Omit<OrderRecord, 'items'>> = [];
  const orderLinesByOrderId = new Map<string, OrderRecordItem[]>();
  const lineUnsubs = new Map<string, () => void>();

  let storeLoaded = false;
  let itemsLoaded = false;
  let readyNotified = false;
  // Single-document real-time mirror of active order quantities (orderQty > 0)
  let liveOrderQuantities: Record<string, number> | null = null;
  let lastSyncedLiveOrderMs = 0;
  let hasServerLiveOrder = false;
  // Tracks the latest stores/{uid}.updatedAt whose items/subcats/orders were ACTUALLY synced from server.
  // Never advanced by onSnapshot(storeRef) alone so heartbeat & push fallbacks never skip catalog fetches.
  let lastSyncedServerUpdatedMs = 0;
  let latestObservedStoreUpdatedMs = 0;
  let hasServerItems = false;
  let hasServerSubcats = false;
  let hasServerOrders = false;
  let lastRealPushChangeMs = 0;
  let pullInFlight = false;
  let pendingRepull = false;
  let pendingRepullForce = false;
  let fallbackPullTimer: number | null = null;

  const storePath = `stores/${uid}`;
  const storeRef = doc(db, 'stores', uid);
  const liveOrderPath = `stores/${uid}/liveOrder/current`;
  const liveOrderRef = doc(db, 'stores', uid, 'liveOrder', 'current');
  const itemsPath = `stores/${uid}/items`;
  const itemsQuery = query(collection(db, 'stores', uid, 'items'), where('ownerId', '==', uid));
  const subcatsPath = `stores/${uid}/subcategories`;
  const subcatsQuery = query(
    collection(db, 'stores', uid, 'subcategories'),
    where('ownerId', '==', uid)
  );
  const ordersPath = `stores/${uid}/orders`;
  const ordersQuery = query(collection(db, 'stores', uid, 'orders'), where('ownerId', '==', uid));

  const clearFallbackPullTimer = () => {
    if (fallbackPullTimer !== null) {
      window.clearTimeout(fallbackPullTimer);
      fallbackPullTimer = null;
    }
  };

  const emitState = () => {
    if (cancelled || !storeLoaded || !itemsLoaded) return;
    const history: OrderRecord[] = orderMetaList
      .map((meta) => ({
        ...meta,
        items: orderLinesByOrderId.get(meta.id) ?? [],
      }))
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));

    // Merge any still-in-flight local additions so snapshots/heartbeats never flash-erase them
    const mergedDepartments = [...departments];
    const pendingDepts = inFlightAddedDeptsByUid.get(uid);
    if (pendingDepts) {
      for (const d of pendingDepts) {
        if (!mergedDepartments.includes(d)) mergedDepartments.push(d);
      }
    }

    const mergedBrands = [...brands];
    const pendingBrands = inFlightAddedBrandsByUid.get(uid);
    if (pendingBrands) {
      for (const b of pendingBrands) {
        if (!mergedBrands.includes(b)) mergedBrands.push(b);
      }
    }

    const mergedSubcats: Record<string, string[]> = {};
    for (const [dept, list] of Object.entries(customSubcategories)) {
      mergedSubcats[dept] = [...list];
    }
    const pendingSubcats = inFlightAddedSubcatsByUid.get(uid);
    if (pendingSubcats) {
      for (const [dept, names] of pendingSubcats.entries()) {
        if (!mergedSubcats[dept]) mergedSubcats[dept] = [];
        for (const name of names) {
          if (!mergedSubcats[dept].includes(name)) {
            mergedSubcats[dept].push(name);
          }
        }
      }
    }

    const nowMs = Date.now();
    const baseItems =
      liveOrderQuantities === null
        ? [...items]
        : items.map((item) => {
            const key = qtyKey(uid, item.id);
            const optimisticQty = inFlightQtyByKey.get(key);
            if (optimisticQty !== undefined) {
              return item.orderQty === optimisticQty ? item : { ...item, orderQty: optimisticQty };
            }
            const serverLiveQty = liveOrderQuantities![item.id] ?? 0;
            const recent = recentQtyWriteByKey.get(key);
            if (recent) {
              if (serverLiveQty === recent.qty || nowMs >= recent.expiresAt) {
                recentQtyWriteByKey.delete(key);
                return item.orderQty === serverLiveQty ? item : { ...item, orderQty: serverLiveQty };
              }
              return item.orderQty === recent.qty ? item : { ...item, orderQty: recent.qty };
            }
            return item.orderQty === serverLiveQty ? item : { ...item, orderQty: serverLiveQty };
          });

    const mergedItems = [...baseItems];
    const pendingItems = inFlightAddedItemsByUid.get(uid);
    if (pendingItems && pendingItems.size > 0) {
      const existingIds = new Set(mergedItems.map((i) => i.id));
      for (const [safeId, pendingItem] of pendingItems.entries()) {
        if (!existingIds.has(safeId)) {
          mergedItems.unshift({ ...pendingItem, id: safeId });
        }
      }
    }

    callbacks.onStateSync({
      departments: mergedDepartments,
      brands: mergedBrands,
      items: mergedItems,
      customSubcategories: mergedSubcats,
      history,
    });

    if (!readyNotified) {
      readyNotified = true;
      callbacks.onSyncReady?.();
    }
  };

  const reportError = (err: unknown, op: OperationType, path: string) => {
    if (isFirestoreInternalAssertionError(err) || isOfflineOrUnavailableError(err)) {
      console.warn(`Transient cloud sync hiccup (${op} ${path}):`, err);
      return;
    }
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      if (!cancelled && callbacks.onSyncError && wrapped instanceof Error) {
        callbacks.onSyncError(wrapped);
      }
    }
  };

  const applyStoreData = (data: DocumentData): number => {
    if (Array.isArray(data.departments)) {
      departments = data.departments.filter((d): d is string => typeof d === 'string');
    }
    if (Array.isArray(data.brands)) {
      brands = data.brands.filter((b): b is string => typeof b === 'string');
    }
    storeLoaded = true;
    return toMillis(data.updatedAt);
  };

  const hasMissingOrderedItems = (quantities: Record<string, number>): boolean => {
    if (!itemsLoaded) return false;
    const knownIds = new Set(items.map((i) => i.id));
    for (const [itemId, qty] of Object.entries(quantities)) {
      if (qty > 0 && !knownIds.has(itemId)) {
        return true;
      }
    }
    return false;
  };

  const pullFromServer = async (force = false): Promise<void> => {
    if (cancelled) return;
    if (activeSeedByUid.has(uid)) return;
    if (pullInFlight) {
      pendingRepull = true;
      if (force) pendingRepullForce = true;
      return;
    }
    pullInFlight = true;
    const startEpoch = getMutationEpoch(uid);
    try {
      // Fast WebChannel-immune REST check (bypasses Safari WebChannel stalls and never
      // collides with active SDK onSnapshot WatchStream targets). Works for both store owners
      // and invited team members via their Firebase ID token.
      let idToken: string | null = null;
      try {
        if (auth.currentUser) {
          idToken = await auth.currentUser.getIdToken();
        }
      } catch {
        idToken = null;
      }

      if (idToken) {
        try {
          const [restStore, restLiveOrder] = await Promise.all([
            fetchStoreDocViaRest(uid, idToken),
            fetchLiveOrderViaRest(uid, idToken),
          ]);
          if (cancelled || getMutationEpoch(uid) !== startEpoch) return;

          let liveOrderUpdated = false;
          let missingOrderedCatalogItem = false;
          if (restLiveOrder && restLiveOrder.exists) {
            const liveMs = restLiveOrder.updatedAtMs;
            if (force || liveMs === 0 || liveMs > lastSyncedLiveOrderMs) {
              liveOrderQuantities = restLiveOrder.quantities;
              hasServerLiveOrder = true;
              if (liveMs > lastSyncedLiveOrderMs) {
                lastSyncedLiveOrderMs = liveMs;
              }
              liveOrderUpdated = true;
              missingOrderedCatalogItem = hasMissingOrderedItems(restLiveOrder.quantities);
            }
          }

          if (restStore) {
            if (!restStore.exists) return;
            const serverUpdatedMs = restStore.updatedAtMs;
            if (serverUpdatedMs > latestObservedStoreUpdatedMs) {
              latestObservedStoreUpdatedMs = serverUpdatedMs;
            }
            const catalogChanged =
              force ||
              missingOrderedCatalogItem ||
              serverUpdatedMs === 0 ||
              serverUpdatedMs > lastSyncedServerUpdatedMs;

            if (!catalogChanged) {
              if (liveOrderUpdated) {
                emitState();
              }
              return;
            }

            const storeParent = `stores/${encodeURIComponent(uid)}`;
            const [restItemsDocs, restSubcatsDocs, restOrdersDocs] = await Promise.all([
              runOwnerQueryViaRest(storeParent, 'items', uid, idToken),
              runOwnerQueryViaRest(storeParent, 'subcategories', uid, idToken),
              runOwnerQueryViaRest(storeParent, 'orders', uid, idToken),
            ]);
            if (cancelled || getMutationEpoch(uid) !== startEpoch) return;

            if (restItemsDocs && restSubcatsDocs && restOrdersDocs) {
              departments = restStore.departments;
              brands = restStore.brands;
              storeLoaded = true;
              items = mapRestItems(uid, restItemsDocs);
              itemsLoaded = true;
              hasServerItems = true;
              customSubcategories = mapRestSubcategories(restSubcatsDocs);
              hasServerSubcats = true;
              orderMetaList = mapRestOrderMeta(restOrdersDocs);
              hasServerOrders = true;

              const activeOrderIds = new Set(orderMetaList.map((o) => o.id));
              for (const existingOrderId of Array.from(orderLinesByOrderId.keys())) {
                if (!activeOrderIds.has(existingOrderId)) {
                  orderLinesByOrderId.delete(existingOrderId);
                }
              }

              if (orderMetaList.length > 0) {
                await Promise.all(
                  orderMetaList.map(async (orderMeta) => {
                    const lineDocs = await runOwnerQueryViaRest(
                      `${storeParent}/orders/${encodeURIComponent(orderMeta.id)}`,
                      'lines',
                      uid,
                      idToken!
                    );
                    if (lineDocs && !cancelled && getMutationEpoch(uid) === startEpoch) {
                      orderLinesByOrderId.set(orderMeta.id, mapRestOrderLines(lineDocs));
                    }
                  })
                );
              }

              if (cancelled || getMutationEpoch(uid) !== startEpoch) return;
              if (serverUpdatedMs > lastSyncedServerUpdatedMs) {
                lastSyncedServerUpdatedMs = serverUpdatedMs;
              }
              emitState();
              return;
            }
          }
        } catch {
          // Ignore transient REST heartbeat errors; live onSnapshot listeners remain active
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'firestore-timeout') {
        return;
      }
      if (isOfflineOrUnavailableError(error) || isFirestoreInternalAssertionError(error)) {
        return;
      }
      if (force) {
        reportError(error, OperationType.GET, storePath);
      }
    } finally {
      pullInFlight = false;
      if (!cancelled && pendingRepull) {
        const nextForce = pendingRepullForce;
        pendingRepull = false;
        pendingRepullForce = false;
        void pullFromServer(nextForce);
      }
    }
  };

  const scheduleFallbackPullIfPushMissed = (observedServerMs: number) => {
    const pushBaselineMs = lastRealPushChangeMs;
    clearFallbackPullTimer();
    fallbackPullTimer = window.setTimeout(() => {
      fallbackPullTimer = null;
      if (cancelled) return;
      if (observedServerMs <= lastSyncedServerUpdatedMs) return;

      // Only skip pulling if a brand-new server push arrived AFTER this storeRef update fired
      if (lastRealPushChangeMs > pushBaselineMs) {
        lastSyncedServerUpdatedMs = Math.max(lastSyncedServerUpdatedMs, observedServerMs);
        return;
      }

      void pullFromServer(false);
    }, 350);
  };

  const startListeners = async () => {
    try {
      const existingStore = await getDoc(storeRef);
      if (cancelled) return;

      let needsItemSeed = allowSeed && !existingStore.exists();

      if (existingStore.exists()) {
        const initialStoreMs = applyStoreData(existingStore.data());
        if (!existingStore.metadata.fromCache && initialStoreMs > latestObservedStoreUpdatedMs) {
          latestObservedStoreUpdatedMs = initialStoreMs;
        }

        const [initialItemsSnap, initialSubcatsSnap, initialOrdersSnap, initialLiveOrderSnap] =
          await Promise.all([
            getDocs(itemsQuery),
            getDocs(subcatsQuery),
            getDocs(ordersQuery),
            getDoc(liveOrderRef).catch(() => null),
          ]);
        if (cancelled) return;

        if (allowSeed && initialItemsSnap.empty && initialLocalState.items.length > 0) {
          needsItemSeed = true;
        } else if (!initialItemsSnap.empty || !allowSeed) {
          // Hydrate fresh server items, subcategories, liveOrder & orders immediately
          const fromServer = !initialItemsSnap.metadata.fromCache;
          items = mapItemsSnapshot(uid, initialItemsSnap, fromServer);
          itemsLoaded = true;
          if (fromServer) hasServerItems = true;
          customSubcategories = mapSubcategoriesSnapshot(initialSubcatsSnap);
          if (!initialSubcatsSnap.metadata.fromCache) hasServerSubcats = true;
          orderMetaList = mapOrderMetaSnapshot(initialOrdersSnap);
          if (orderMetaList.length > 0) {
            await Promise.all(
              orderMetaList.map(async (orderMeta) => {
                const linesQ = query(
                  collection(db, 'stores', uid, 'orders', orderMeta.id, 'lines'),
                  where('ownerId', '==', uid)
                );
                const lineSnap = await getDocs(linesQ);
                if (!cancelled) {
                  orderLinesByOrderId.set(orderMeta.id, mapOrderLinesSnapshot(lineSnap));
                }
              })
            );
            if (cancelled) return;
          }
          if (!initialOrdersSnap.metadata.fromCache) hasServerOrders = true;

          if (initialLiveOrderSnap && initialLiveOrderSnap.exists()) {
            knownLiveOrderExistsByUid.add(uid);
            const liveData = initialLiveOrderSnap.data();
            liveOrderQuantities = parseLiveOrderMapFromSdk(liveData);
            const liveMs = toMillis(liveData.updatedAt);
            if (!initialLiveOrderSnap.metadata.fromCache) {
              hasServerLiveOrder = true;
              if (liveMs > lastSyncedLiveOrderMs) {
                lastSyncedLiveOrderMs = liveMs;
              }
            }
          } else {
            // One-time backfill of liveOrder/current from existing Firestore items using setDoc (create)
            const backfilled = buildQuantitiesMapFromItems(items);
            liveOrderQuantities = backfilled;
            try {
              await replaceLiveOrderQuantities(uid, backfilled);
            } catch {
              // Non-fatal: items snapshot already has orderQty values
            }
          }

          if (fromServer && initialStoreMs > lastSyncedServerUpdatedMs) {
            lastSyncedServerUpdatedMs = initialStoreMs;
          }
          emitState();
        }
      }

      if (needsItemSeed) {
        const seedTask = seedStoreInFirestore(uid, initialLocalState, existingStore.exists());
        activeSeedByUid.set(uid, seedTask);
        try {
          await seedTask;
        } finally {
          if (activeSeedByUid.get(uid) === seedTask) {
            activeSeedByUid.delete(uid);
          }
        }
        if (cancelled) return;
      }
    } catch (error) {
      if (isOfflineOrUnavailableError(error) || isFirestoreInternalAssertionError(error)) {
        console.warn('Initial cloud load hit a transient connection hiccup; attaching live listeners:', error);
      } else {
        reportError(error, OperationType.GET, storePath);
        return;
      }
    }

    let initialItemsFrameHandled = false;
    let initialSubcatsFrameHandled = false;
    let initialOrdersFrameHandled = false;

    // 1. Store metadata listener (acts as instant push signal for catalog/category/order-history changes)
    unsubscribers.push(
      onSnapshot(
        storeRef,
        (snap) => {
          if (cancelled || !snap.exists()) return;
          const serverMs = applyStoreData(snap.data());
          emitState();

          if (!snap.metadata.fromCache && serverMs > 0) {
            if (serverMs > latestObservedStoreUpdatedMs) {
              latestObservedStoreUpdatedMs = serverMs;
            }
            if (serverMs > lastSyncedServerUpdatedMs) {
              scheduleFallbackPullIfPushMissed(serverMs);
            }
          }
        },
        (error) => reportError(error, OperationType.GET, storePath)
      )
    );

    // 1b. Single-document live active order mirror listener (instant 1-read sync across all devices)
    unsubscribers.push(
      onSnapshot(
        liveOrderRef,
        (snap) => {
          if (cancelled || !snap.exists()) return;
          knownLiveOrderExistsByUid.add(uid);
          const isFromCache = snap.metadata.fromCache;
          const hasPending = snap.metadata.hasPendingWrites;
          if (isFromCache && !hasPending && hasServerLiveOrder) {
            return;
          }
          const data = snap.data();
          const parsed = parseLiveOrderMapFromSdk(data);
          liveOrderQuantities = parsed;
          if (!isFromCache) {
            hasServerLiveOrder = true;
            const liveMs = toMillis(data.updatedAt);
            if (liveMs > lastSyncedLiveOrderMs) {
              lastSyncedLiveOrderMs = liveMs;
            }
          }
          emitState();
          if (!isFromCache && hasMissingOrderedItems(parsed)) {
            void pullFromServer(true);
          }
        },
        (error) => reportError(error, OperationType.GET, liveOrderPath)
      )
    );

    // 2. Catalog items + live active order quantities listener
    unsubscribers.push(
      onSnapshot(
        itemsQuery,
        (snapshot) => {
          if (cancelled) return;
          const isFromCache = snapshot.metadata.fromCache;
          const hasPending = snapshot.metadata.hasPendingWrites;

          // Never overwrite fresh server order quantities with stale cache frames
          if (isFromCache && !hasPending && hasServerItems) {
            return;
          }
          if (isFromCache && snapshot.empty && items.length > 0) {
            return;
          }

          items = mapItemsSnapshot(uid, snapshot, !isFromCache);
          itemsLoaded = true;

          if (!isFromCache) {
            hasServerItems = true;
            if (initialItemsFrameHandled && snapshot.docChanges().length > 0) {
              lastRealPushChangeMs = Date.now();
            }
            initialItemsFrameHandled = true;
          }

          emitState();
        },
        (error) => reportError(error, OperationType.LIST, itemsPath)
      )
    );

    // 3. Custom subcategories listener
    unsubscribers.push(
      onSnapshot(
        subcatsQuery,
        (snapshot) => {
          if (cancelled) return;
          const isFromCache = snapshot.metadata.fromCache;
          const hasPending = snapshot.metadata.hasPendingWrites;

          if (isFromCache && !hasPending && hasServerSubcats) {
            return;
          }
          if (isFromCache && snapshot.empty && Object.keys(customSubcategories).length > 0) {
            return;
          }

          customSubcategories = mapSubcategoriesSnapshot(snapshot);

          if (!isFromCache) {
            hasServerSubcats = true;
            if (initialSubcatsFrameHandled && snapshot.docChanges().length > 0) {
              lastRealPushChangeMs = Date.now();
            }
            initialSubcatsFrameHandled = true;
          }

          emitState();
        },
        (error) => reportError(error, OperationType.LIST, subcatsPath)
      )
    );

    // 4. Logged Order History + per-order line listeners
    unsubscribers.push(
      onSnapshot(
        ordersQuery,
        (snapshot) => {
          if (cancelled) return;
          const isFromCache = snapshot.metadata.fromCache;
          const hasPending = snapshot.metadata.hasPendingWrites;

          if (isFromCache && !hasPending && hasServerOrders) {
            return;
          }

          const activeIds = new Set<string>();
          orderMetaList = mapOrderMetaSnapshot(snapshot);
          for (const meta of orderMetaList) {
            activeIds.add(meta.id);
          }

          for (const [oid, unsub] of lineUnsubs.entries()) {
            if (!activeIds.has(oid)) {
              unsub();
              lineUnsubs.delete(oid);
              orderLinesByOrderId.delete(oid);
            }
          }

          for (const oid of activeIds) {
            if (lineUnsubs.has(oid)) continue;
            const linesPath = `stores/${uid}/orders/${oid}/lines`;
            const linesQuery = query(
              collection(db, 'stores', uid, 'orders', oid, 'lines'),
              where('ownerId', '==', uid)
            );
            const unsubLines = onSnapshot(
              linesQuery,
              (lineSnap) => {
                if (cancelled) return;
                orderLinesByOrderId.set(oid, mapOrderLinesSnapshot(lineSnap));
                emitState();
              },
              (error) => reportError(error, OperationType.LIST, linesPath)
            );
            lineUnsubs.set(oid, unsubLines);
          }

          if (!isFromCache) {
            hasServerOrders = true;
            if (initialOrdersFrameHandled && snapshot.docChanges().length > 0) {
              lastRealPushChangeMs = Date.now();
            }
            initialOrdersFrameHandled = true;
          }

          emitState();
        },
        (error) => reportError(error, OperationType.LIST, ordersPath)
      )
    );

    // 5. Zero-stall real-time REST fallback: checks store metadata + liveOrder on focus,
    // pageshow, visibility change, reconnect, and every 2s while visible without ever
    // touching or toggling the Firestore SDK WatchStream transport.
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void pullFromServer(false);
      }
    };
    const handleForeground = () => {
      if (document.visibilityState === 'visible') {
        void pullFromServer(false);
      }
    };
    const handleOnline = () => {
      void pullFromServer(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleForeground);
    window.addEventListener('pageshow', handleForeground);
    window.addEventListener('online', handleOnline);
    const heartbeatTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pullFromServer(false);
      }
    }, REALTIME_HEARTBEAT_MS);

    unsubscribers.push(() => {
      clearFallbackPullTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleForeground);
      window.removeEventListener('pageshow', handleForeground);
      window.removeEventListener('online', handleOnline);
      window.clearInterval(heartbeatTimer);
    });
  };

  void startListeners();

  return {
    unsubscribe: () => {
      cancelled = true;
      clearFallbackPullTimer();
      for (const unsub of unsubscribers) {
        unsub();
      }
      for (const unsub of lineUnsubs.values()) {
        unsub();
      }
      lineUnsubs.clear();
    },
    forceSyncNow: () => pullFromServer(true),
  };
}

// =============================================================================
// Granular Cloud Mutations (Instant Real-Time Sync Across Devices)
// =============================================================================

async function writeSingleOrderQtyNow(
  uid: string,
  item: InventoryItem,
  safeQty: number
): Promise<void> {
  const safeId = sanitizeDocId(item.id, 'sku');
  const path = `stores/${uid}/items/${safeId}`;
  const ref = doc(db, 'stores', uid, 'items', safeId);

  try {
    await runWriteWithSocketRecovery(() =>
      updateDoc(ref, {
        orderQty: safeQty,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    if (isUpdateMissingDocError(error)) {
      try {
        await runWriteWithSocketRecovery(() =>
          setDoc(ref, buildItemCreatePayload(uid, { ...item, orderQty: safeQty }))
        );
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, path);
      }
    } else {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  // Update the 1-document liveOrder mirror so all other devices receive the exact quantity
  // in 1 single read without re-reading the entire 582-item catalog.
  await upsertLiveOrderQuantities(uid, { [safeId]: safeQty });
}

/**
 * Serializes rapid order quantity taps per item so Firestore always receives
 * the latest quantity in strict order and local UI never snaps backwards.
 */
export async function cloudUpdateOrderQty(
  uid: string,
  item: InventoryItem,
  nextQty: number
): Promise<void> {
  const safeId = sanitizeDocId(item.id, 'sku');
  const safeQty = clampInt(nextQty, 0, 100000);
  const key = qtyKey(uid, safeId);

  bumpMutationEpoch(uid);
  inFlightQtyByKey.set(key, safeQty);
  recentQtyWriteByKey.set(key, { qty: safeQty, expiresAt: Date.now() + RECENT_QTY_GRACE_MS });
  pendingQtyTaskByKey.set(key, { item, qty: safeQty });

  if (runningQtyWorkerKeys.has(key)) {
    return;
  }

  runningQtyWorkerKeys.add(key);
  let lastWrittenQty = safeQty;
  try {
    await waitForPendingSeed(uid);
    while (pendingQtyTaskByKey.has(key)) {
      const nextTask = pendingQtyTaskByKey.get(key)!;
      pendingQtyTaskByKey.delete(key);
      lastWrittenQty = nextTask.qty;
      await writeSingleOrderQtyNow(uid, nextTask.item, nextTask.qty);
    }
  } finally {
    runningQtyWorkerKeys.delete(key);
    if (!pendingQtyTaskByKey.has(key)) {
      inFlightQtyByKey.delete(key);
      recentQtyWriteByKey.set(key, {
        qty: lastWrittenQty,
        expiresAt: Date.now() + RECENT_QTY_GRACE_MS,
      });
    }
  }
}

export async function cloudBatchUpdateOrderQtys(
  uid: string,
  updates: Array<{ item: InventoryItem; orderQty: number }>
): Promise<void> {
  if (updates.length === 0) return;
  bumpMutationEpoch(uid);
  await waitForPendingSeed(uid);

  const trackedEntries: Array<{ key: string; qty: number }> = [];
  const ops: BatchOp[] = updates.map(({ item, orderQty }) => {
    const safeId = sanitizeDocId(item.id, 'sku');
    const safeQty = clampInt(orderQty, 0, 100000);
    const key = qtyKey(uid, safeId);
    inFlightQtyByKey.set(key, safeQty);
    recentQtyWriteByKey.set(key, { qty: safeQty, expiresAt: Date.now() + RECENT_QTY_GRACE_MS });
    trackedEntries.push({ key, qty: safeQty });
    const ref = doc(db, 'stores', uid, 'items', safeId);
    return (batch) => {
      batch.update(ref, {
        orderQty: safeQty,
        updatedAt: serverTimestamp(),
      });
    };
  });

  const liveDelta: Record<string, number> = {};
  for (const { item, orderQty } of updates) {
    liveDelta[sanitizeDocId(item.id, 'sku')] = clampInt(orderQty, 0, 100000);
  }

  try {
    await commitChunkedOps(ops, `stores/${uid}/items`, MAX_ITEM_BATCH_OPS);
    await upsertLiveOrderQuantities(uid, liveDelta);
  } catch (error) {
    // Fallback per-item upsert if any document wasn't seeded yet
    if (isUpdateMissingDocError(error)) {
      await Promise.all(
        updates.map(({ item, orderQty }) => writeSingleOrderQtyNow(uid, item, clampInt(orderQty, 0, 100000)))
      );
      return;
    }
    throw error;
  } finally {
    for (const { key, qty } of trackedEntries) {
      if (!pendingQtyTaskByKey.has(key) && !runningQtyWorkerKeys.has(key)) {
        inFlightQtyByKey.delete(key);
        recentQtyWriteByKey.set(key, { qty, expiresAt: Date.now() + RECENT_QTY_GRACE_MS });
      }
    }
  }
}

export async function cloudSaveItem(
  uid: string,
  item: InventoryItem,
  isNew: boolean,
  _nextDepartments?: string[],
  _nextBrands?: string[]
): Promise<void> {
  const safeId = sanitizeDocId(item.id, 'sku');
  const cleanDept = clampNonEmptyString(item.department, 120, 'OTHER / GENERAL');
  const cleanBrand = clampNonEmptyString(item.brand, 120, 'General');
  const itemPath = `stores/${uid}/items/${safeId}`;
  const itemRef = doc(db, 'stores', uid, 'items', safeId);
  const storeRef = doc(db, 'stores', uid);

  addInFlightDept(uid, cleanDept);
  addInFlightBrand(uid, cleanBrand);
  if (isNew) {
    addInFlightItem(uid, safeId, item);
  }

  try {
    await waitForPendingSeed(uid);

    // Write the item FIRST so that as soon as stores/{uid}.updatedAt advances below,
    // any other device pulling immediately sees the new/updated item with zero race.
    if (isNew) {
      try {
        await setDoc(itemRef, buildItemCreatePayload(uid, item));
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, itemPath);
      }
    } else {
      try {
        await updateDoc(itemRef, {
          department: cleanDept,
          brand: cleanBrand,
          fullName: clampNonEmptyString(item.fullName, 200, 'Unnamed Product'),
          flavor: clampNonEmptyString(item.flavor || item.fullName, 200, 'Unnamed Product'),
          onHand: clampInt(item.onHand, 0, 1000000),
          parLevel: clampInt(item.parLevel, 0, 1000000),
          orderQty: clampInt(item.orderQty, 0, 100000),
          notes: clampString(item.notes, 500),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        if (isUpdateMissingDocError(error)) {
          try {
            await setDoc(itemRef, buildItemCreatePayload(uid, item));
          } catch (createErr) {
            handleFirestoreError(createErr, OperationType.CREATE, itemPath);
          }
        } else {
          handleFirestoreError(error, OperationType.UPDATE, itemPath);
        }
      }
    }

    // Mirror orderQty into liveOrder/current so active order lists stay strictly identical across devices
    await upsertLiveOrderQuantities(uid, { [safeId]: clampInt(item.orderQty, 0, 100000) });

    // Atomically register category & brand and stamp stores/{uid}.updatedAt to notify other devices
    try {
      await runWriteWithSocketRecovery(() =>
        updateDoc(storeRef, {
          departments: arrayUnion(cleanDept),
          brands: arrayUnion(cleanBrand),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `stores/${uid}`);
    }
  } finally {
    removeInFlightDept(uid, cleanDept);
    removeInFlightBrand(uid, cleanBrand);
    if (isNew) {
      removeInFlightItem(uid, safeId);
    }
  }
}

export async function cloudDeleteItem(uid: string, itemId: string): Promise<void> {
  const safeId = sanitizeDocId(itemId, 'sku');
  bumpMutationEpoch(uid);
  removeInFlightItem(uid, safeId);
  await waitForPendingSeed(uid);
  const path = `stores/${uid}/items/${safeId}`;
  try {
    await runWriteWithSocketRecovery(() => deleteDoc(doc(db, 'stores', uid, 'items', safeId)));
  } catch (error) {
    if (isNotFoundFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  await upsertLiveOrderQuantities(uid, { [safeId]: 0 });
  await touchStoreUpdatedAt(uid);
}

/**
 * Atomically adds a new category to the store using arrayUnion so rapid additions
 * or concurrent devices never overwrite or lose each other's categories.
 */
export async function cloudAddDepartment(uid: string, department: string): Promise<void> {
  const cleanDept = clampNonEmptyString(department, 120, '');
  if (!cleanDept) return;

  addInFlightDept(uid, cleanDept);
  const path = `stores/${uid}`;
  try {
    await waitForPendingSeed(uid);
    await updateDoc(doc(db, 'stores', uid), {
      departments: arrayUnion(cleanDept),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  } finally {
    removeInFlightDept(uid, cleanDept);
  }
}

/**
 * Atomically adds a new subcategory document and registers its brand/department on the
 * parent store using arrayUnion so newly added subcategories never vanish or collide.
 */
export async function cloudAddSubcategory(
  uid: string,
  department: string,
  name: string,
  _nextBrands?: string[]
): Promise<void> {
  const cleanDept = clampNonEmptyString(department, 120, '');
  const cleanName = clampNonEmptyString(name, 120, '');
  if (!cleanDept || !cleanName) return;

  addInFlightDept(uid, cleanDept);
  addInFlightBrand(uid, cleanName);
  addInFlightSubcat(uid, cleanDept, cleanName);

  const subId = makeSubcategoryDocId(cleanDept, cleanName);
  const subPath = `stores/${uid}/subcategories/${subId}`;
  const subRef = doc(db, 'stores', uid, 'subcategories', subId);
  const storeRef = doc(db, 'stores', uid);

  try {
    await waitForPendingSeed(uid);

    // Ensure the subcategory doc exists (use updateDoc if it already existed to avoid createdAt rule mismatch)
    let existsAlready = false;
    try {
      const snap = await getDoc(subRef);
      existsAlready = snap.exists();
    } catch {
      existsAlready = false;
    }

    if (existsAlready) {
      try {
        await updateDoc(subRef, {
          department: cleanDept,
          name: cleanName,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, subPath);
      }
    } else {
      try {
        await setDoc(subRef, {
          ownerId: uid,
          department: cleanDept,
          name: cleanName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, subPath);
      }
    }

    try {
      await updateDoc(storeRef, {
        departments: arrayUnion(cleanDept),
        brands: arrayUnion(cleanName),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `stores/${uid}`);
    }
  } finally {
    removeInFlightDept(uid, cleanDept);
    removeInFlightBrand(uid, cleanName);
    removeInFlightSubcat(uid, cleanDept, cleanName);
  }
}

export async function cloudUpdateDepartments(
  uid: string,
  nextDepartments: string[]
): Promise<void> {
  await waitForPendingSeed(uid);
  const path = `stores/${uid}`;
  try {
    await updateDoc(doc(db, 'stores', uid), {
      departments: sanitizeDepartments(nextDepartments),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cloudRenameDepartment(
  uid: string,
  oldName: string,
  newName: string,
  nextDepartments: string[],
  affectedItemIds: string[],
  oldCustomSubcats: string[]
): Promise<void> {
  clearInFlightDept(uid, oldName);
  await waitForPendingSeed(uid);
  const cleanNew = clampNonEmptyString(newName, 120, oldName);
  const storeRef = doc(db, 'stores', uid);

  try {
    await updateDoc(storeRef, {
      departments: sanitizeDepartments(nextDepartments),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stores/${uid}`);
  }

  const ops: BatchOp[] = [];
  for (const itemId of affectedItemIds) {
    const safeId = sanitizeDocId(itemId, 'sku');
    const itemRef = doc(db, 'stores', uid, 'items', safeId);
    ops.push((batch) => {
      batch.update(itemRef, {
        department: cleanNew,
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const subName of oldCustomSubcats) {
    const oldSubId = makeSubcategoryDocId(oldName, subName);
    const newSubId = makeSubcategoryDocId(cleanNew, subName);
    if (oldSubId !== newSubId) {
      ops.push((batch) => {
        batch.delete(doc(db, 'stores', uid, 'subcategories', oldSubId));
      });
      ops.push((batch) => {
        batch.set(doc(db, 'stores', uid, 'subcategories', newSubId), {
          ownerId: uid,
          department: cleanNew,
          name: clampNonEmptyString(subName, 120, 'General'),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }
  }

  await commitChunkedOps(ops, `stores/${uid}`, MAX_ITEM_BATCH_OPS);
  await touchStoreUpdatedAt(uid);
}

export async function cloudDeleteDepartment(
  uid: string,
  department: string,
  nextDepartments: string[],
  deletedItemIds: string[],
  deletedCustomSubcats: string[]
): Promise<void> {
  clearInFlightDept(uid, department);
  await waitForPendingSeed(uid);
  const storeRef = doc(db, 'stores', uid);

  try {
    await updateDoc(storeRef, {
      departments: sanitizeDepartments(nextDepartments),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stores/${uid}`);
  }

  const ops: BatchOp[] = [];
  for (const itemId of deletedItemIds) {
    const safeId = sanitizeDocId(itemId, 'sku');
    ops.push((batch) => {
      batch.delete(doc(db, 'stores', uid, 'items', safeId));
    });
  }

  for (const subName of deletedCustomSubcats) {
    const subId = makeSubcategoryDocId(department, subName);
    ops.push((batch) => {
      batch.delete(doc(db, 'stores', uid, 'subcategories', subId));
    });
  }

  await commitChunkedOps(ops, `stores/${uid}`, MAX_ITEM_BATCH_OPS);
  if (deletedItemIds.length > 0) {
    const clearDeleted: Record<string, number> = {};
    for (const itemId of deletedItemIds) {
      clearDeleted[sanitizeDocId(itemId, 'sku')] = 0;
    }
    await upsertLiveOrderQuantities(uid, clearDeleted);
  }
  await touchStoreUpdatedAt(uid);
}

export async function cloudCompleteOrder(
  uid: string,
  record: OrderRecord,
  receivedItems: Array<{ item: InventoryItem; onHand: number }>
): Promise<void> {
  bumpMutationEpoch(uid);
  const trackedKeys: string[] = [];
  for (const { item } of receivedItems) {
    const safeId = sanitizeDocId(item.id, 'sku');
    const key = qtyKey(uid, safeId);
    inFlightQtyByKey.set(key, 0);
    recentQtyWriteByKey.set(key, { qty: 0, expiresAt: Date.now() + RECENT_QTY_GRACE_MS });
    trackedKeys.push(key);
  }

  try {
    await waitForPendingSeed(uid);
    await cloudWriteOrderRecordOnly(uid, record);

    const ops: BatchOp[] = receivedItems.map(({ item, onHand }) => {
      const safeId = sanitizeDocId(item.id, 'sku');
      const ref = doc(db, 'stores', uid, 'items', safeId);
      return (batch) => {
        batch.update(ref, {
          onHand: clampInt(onHand, 0, 1000000),
          orderQty: 0,
          updatedAt: serverTimestamp(),
        });
      };
    });

    try {
      await commitChunkedOps(ops, `stores/${uid}/items`, MAX_ITEM_BATCH_OPS);
    } catch (error) {
      if (isUpdateMissingDocError(error)) {
        await Promise.all(
          receivedItems.map(async ({ item, onHand }) => {
            const safeId = sanitizeDocId(item.id, 'sku');
            const ref = doc(db, 'stores', uid, 'items', safeId);
            await setDoc(ref, buildItemCreatePayload(uid, { ...item, onHand, orderQty: 0 }));
          })
        );
      } else {
        throw error;
      }
    }

    const clearedMap: Record<string, number> = {};
    for (const { item } of receivedItems) {
      clearedMap[sanitizeDocId(item.id, 'sku')] = 0;
    }
    await upsertLiveOrderQuantities(uid, clearedMap);
    await touchStoreUpdatedAt(uid);
  } finally {
    for (const key of trackedKeys) {
      if (!pendingQtyTaskByKey.has(key) && !runningQtyWorkerKeys.has(key)) {
        inFlightQtyByKey.delete(key);
        recentQtyWriteByKey.set(key, { qty: 0, expiresAt: Date.now() + RECENT_QTY_GRACE_MS });
      }
    }
  }
}

/**
 * Reconciles bulk catalog imports or full catalog reset against Firestore
 * in rule-safe 8-doc parallel batches.
 */
export async function cloudReplaceOrMergeCatalog(
  uid: string,
  nextState: PersistedInventoryState,
  previousItems: InventoryItem[],
  clearHistory = false
): Promise<void> {
  clearAllInFlightForUid(uid);
  await waitForPendingSeed(uid);
  const storeRef = doc(db, 'stores', uid);

  try {
    await updateDoc(storeRef, {
      departments: sanitizeDepartments(nextState.departments),
      brands: sanitizeBrands(nextState.brands),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stores/${uid}`);
  }

  const prevById = new Map(previousItems.map((i) => [sanitizeDocId(i.id, 'sku'), i]));
  const nextIds = new Set<string>();
  const ops: BatchOp[] = [];

  for (const item of nextState.items) {
    const safeId = sanitizeDocId(item.id, 'sku');
    if (nextIds.has(safeId)) continue;
    nextIds.add(safeId);
    const ref = doc(db, 'stores', uid, 'items', safeId);
    const prev = prevById.get(safeId);

    if (!prev) {
      ops.push((batch) => {
        batch.set(ref, buildItemCreatePayload(uid, item));
      });
    } else if (
      prev.department !== item.department ||
      prev.brand !== item.brand ||
      prev.fullName !== item.fullName ||
      prev.flavor !== item.flavor ||
      prev.onHand !== item.onHand ||
      prev.parLevel !== item.parLevel ||
      prev.orderQty !== item.orderQty ||
      (prev.notes ?? '') !== (item.notes ?? '')
    ) {
      ops.push((batch) => {
        batch.update(ref, {
          department: clampNonEmptyString(item.department, 120, 'OTHER / GENERAL'),
          brand: clampNonEmptyString(item.brand, 120, 'General'),
          fullName: clampNonEmptyString(item.fullName, 200, 'Unnamed Product'),
          flavor: clampNonEmptyString(item.flavor || item.fullName, 200, 'Unnamed Product'),
          onHand: clampInt(item.onHand, 0, 1000000),
          parLevel: clampInt(item.parLevel, 0, 1000000),
          orderQty: clampInt(item.orderQty, 0, 100000),
          notes: clampString(item.notes, 500),
          updatedAt: serverTimestamp(),
        });
      });
    }
  }

  for (const oldId of prevById.keys()) {
    if (!nextIds.has(oldId)) {
      ops.push((batch) => {
        batch.delete(doc(db, 'stores', uid, 'items', oldId));
      });
    }
  }

  if (clearHistory) {
    try {
      const subSnap = await getDocs(
        query(collection(db, 'stores', uid, 'subcategories'), where('ownerId', '==', uid))
      );
      for (const sd of subSnap.docs) {
        ops.push((batch) => batch.delete(sd.ref));
      }

      const orderSnap = await getDocs(
        query(collection(db, 'stores', uid, 'orders'), where('ownerId', '==', uid))
      );
      for (const od of orderSnap.docs) {
        const lineSnap = await getDocs(
          query(collection(db, 'stores', uid, 'orders', od.id, 'lines'), where('ownerId', '==', uid))
        );
        for (const ld of lineSnap.docs) {
          ops.push((batch) => batch.delete(ld.ref));
        }
        ops.push((batch) => batch.delete(od.ref));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `stores/${uid}/orders`);
    }
  }

  await commitChunkedOps(ops, `stores/${uid}`, MAX_ITEM_BATCH_OPS);
  await replaceLiveOrderQuantities(uid, buildQuantitiesMapFromItems(nextState.items));
  await touchStoreUpdatedAt(uid);
}

/**
 * Strictly additive helper that seeds new items into a subcategory in rule-safe
 * 8-doc batches without touching or overwriting any existing items, orders, or history.
 */
export async function cloudAddItemsToSubcategory(
  uid: string,
  department: string,
  subcategory: string,
  newItems: InventoryItem[]
): Promise<void> {
  if (newItems.length === 0) return;

  const cleanDept = clampNonEmptyString(department, 120, 'OTHER / GENERAL');
  const cleanBrand = clampNonEmptyString(subcategory, 120, 'General');
  const storeRef = doc(db, 'stores', uid);

  addInFlightDept(uid, cleanDept);
  addInFlightBrand(uid, cleanBrand);

  const trackedIds: string[] = [];
  const ops: BatchOp[] = [];
  const seenIds = new Set<string>();

  for (const item of newItems) {
    const safeId = sanitizeDocId(item.id, 'sku');
    if (seenIds.has(safeId)) continue;
    seenIds.add(safeId);
    trackedIds.push(safeId);
    addInFlightItem(uid, safeId, item);
    const ref = doc(db, 'stores', uid, 'items', safeId);
    ops.push((batch) => {
      batch.set(ref, buildItemCreatePayload(uid, item));
    });
  }

  try {
    await waitForPendingSeed(uid);
    await commitChunkedOps(ops, `stores/${uid}`, MAX_ITEM_BATCH_OPS);

    try {
      await runWriteWithSocketRecovery(() =>
        updateDoc(storeRef, {
          departments: arrayUnion(cleanDept),
          brands: arrayUnion(cleanBrand),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `stores/${uid}`);
    }
  } finally {
    removeInFlightDept(uid, cleanDept);
    removeInFlightBrand(uid, cleanBrand);
    for (const safeId of trackedIds) {
      removeInFlightItem(uid, safeId);
    }
  }
}

/**
 * Strictly additive helper that registers multiple subcategories and seeds their
 * items in rule-safe 8-doc batches without touching any existing items, orders, or history.
 */
export async function cloudAddSubcategoriesAndItems(
  uid: string,
  department: string,
  subcategories: string[],
  newItems: InventoryItem[]
): Promise<void> {
  const cleanDept = clampNonEmptyString(department, 120, 'OTHER / GENERAL');
  const cleanSubcategories = Array.from(
    new Set(
      subcategories
        .map((sub) => clampNonEmptyString(sub, 120, ''))
        .filter((sub) => sub.length > 0)
    )
  );
  if (cleanSubcategories.length === 0 && newItems.length === 0) return;

  const storeRef = doc(db, 'stores', uid);

  addInFlightDept(uid, cleanDept);
  for (const sub of cleanSubcategories) {
    addInFlightBrand(uid, sub);
    addInFlightSubcat(uid, cleanDept, sub);
  }

  const trackedIds: string[] = [];
  const ops: BatchOp[] = [];
  const seenIds = new Set<string>();

  try {
    await waitForPendingSeed(uid);

    // Ensure custom subcategory docs exist without overwriting existing createdAt timestamps
    for (const sub of cleanSubcategories) {
      const subId = makeSubcategoryDocId(cleanDept, sub);
      const subRef = doc(db, 'stores', uid, 'subcategories', subId);
      let existsAlready = false;
      try {
        const snap = await getDoc(subRef);
        existsAlready = snap.exists();
      } catch {
        existsAlready = false;
      }

      if (!existsAlready) {
        ops.push((batch) => {
          batch.set(subRef, {
            ownerId: uid,
            department: cleanDept,
            name: sub,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
      }
    }

    for (const item of newItems) {
      const safeId = sanitizeDocId(item.id, 'sku');
      if (seenIds.has(safeId)) continue;
      seenIds.add(safeId);
      trackedIds.push(safeId);
      addInFlightItem(uid, safeId, item);
      const ref = doc(db, 'stores', uid, 'items', safeId);
      ops.push((batch) => {
        batch.set(ref, buildItemCreatePayload(uid, item));
      });
    }

    if (ops.length > 0) {
      await commitChunkedOps(ops, `stores/${uid}`, MAX_ITEM_BATCH_OPS);
    }

    try {
      await runWriteWithSocketRecovery(() =>
        updateDoc(storeRef, {
          departments: arrayUnion(cleanDept),
          ...(cleanSubcategories.length > 0 ? { brands: arrayUnion(...cleanSubcategories) } : {}),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `stores/${uid}`);
    }
  } finally {
    removeInFlightDept(uid, cleanDept);
    for (const sub of cleanSubcategories) {
      removeInFlightBrand(uid, sub);
      removeInFlightSubcat(uid, cleanDept, sub);
    }
    for (const safeId of trackedIds) {
      removeInFlightItem(uid, safeId);
    }
  }
}

/**
 * Safely deletes untouched auto-seeded items/subcategories from the temporary separate
 * HOOKAH FLAVOR department if v1 created them, without touching any user data or ordered items.
 */
export async function cloudCleanupAutoSeededHookahDepartment(
  uid: string,
  legacyDeptName: string,
  itemIdsToDelete: string[],
  subcatNamesToDelete: string[],
  removeDepartmentEntry: boolean
): Promise<void> {
  if (itemIdsToDelete.length === 0 && subcatNamesToDelete.length === 0 && !removeDepartmentEntry) {
    return;
  }

  await waitForPendingSeed(uid);

  const ops: BatchOp[] = [];
  const seenItemIds = new Set<string>();
  for (const id of itemIdsToDelete) {
    const safeId = sanitizeDocId(id, 'sku');
    if (seenItemIds.has(safeId)) continue;
    seenItemIds.add(safeId);
    removeInFlightItem(uid, safeId);
    ops.push((batch) => {
      batch.delete(doc(db, 'stores', uid, 'items', safeId));
    });
  }

  for (const subName of subcatNamesToDelete) {
    const subId = makeSubcategoryDocId(legacyDeptName, subName);
    ops.push((batch) => {
      batch.delete(doc(db, 'stores', uid, 'subcategories', subId));
    });
  }

  if (ops.length > 0) {
    await commitChunkedOps(ops, `stores/${uid}`, MAX_ITEM_BATCH_OPS);
  }

  if (removeDepartmentEntry || subcatNamesToDelete.length > 0) {
    const storeRef = doc(db, 'stores', uid);
    try {
      await runWriteWithSocketRecovery(() =>
        updateDoc(storeRef, {
          ...(removeDepartmentEntry ? { departments: arrayRemove(legacyDeptName) } : {}),
          ...(subcatNamesToDelete.length > 0 ? { brands: arrayRemove(...subcatNamesToDelete) } : {}),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `stores/${uid}`);
    }
  }
}



