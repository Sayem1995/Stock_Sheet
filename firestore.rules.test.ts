/**
 * Phase 0: Payload-First Security TDD specification for StockSheet Firestore rules.
 * Documents and validates all 12 adversarial ("Dirty Dozen") payloads against
 * the blueprint schema constraints and Firestore security rules invariants.
 */

export interface AdversarialPayloadCase {
  id: number;
  name: string;
  pillar: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
  guardRule: string;
}

export const DIRTY_DOZEN_PAYLOADS: AdversarialPayloadCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read/Write',
    pillar: 'Pillar 1 / Master Gate',
    operation: 'get',
    path: '/stores/userA/items/sku-1',
    auth: null,
    expected: 'PERMISSION_DENIED',
    guardRule: 'isSignedIn() && request.auth.token.email_verified == true',
  },
  {
    id: 2,
    name: 'Unverified Email Spoof',
    pillar: 'Verified Users Gate',
    operation: 'create',
    path: '/stores/userA',
    auth: { uid: 'userA', email_verified: false },
    payload: {
      ownerId: 'userA',
      departments: ['VAPES'],
      brands: ['CALI 20K'],
    },
    expected: 'PERMISSION_DENIED',
    guardRule: 'request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Cross-Tenant Catalog Theft',
    pillar: 'Pillar 6 & 8 / Isolation & Query Enforcer',
    operation: 'list',
    path: '/stores/userA/items',
    auth: { uid: 'userB', email_verified: true },
    expected: 'PERMISSION_DENIED',
    guardRule: 'isOwner(storeId) && existing().ownerId == request.auth.uid',
  },
  {
    id: 4,
    name: 'Identity Spoofing on Create',
    pillar: 'Pillar 2 / Identity Integrity',
    operation: 'create',
    path: '/stores/userA/items/sku-1',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userB',
      department: 'VAPES',
      brand: 'CALI 20K',
      fullName: 'Cali 20K L.A. Mint',
      flavor: 'L.A. Mint',
      onHand: 0,
      parLevel: 0,
      orderQty: 1,
      notes: '',
    },
    expected: 'PERMISSION_DENIED',
    guardRule: 'data.ownerId == request.auth.uid && data.ownerId == storeId',
  },
  {
    id: 5,
    name: 'Shadow / Ghost Field Injection',
    pillar: 'Pillar 2 / Anti-Update-Gap (hasOnly)',
    operation: 'create',
    path: '/stores/userA/items/sku-1',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      department: 'VAPES',
      brand: 'CALI 20K',
      fullName: 'Cali 20K L.A. Mint',
      flavor: 'L.A. Mint',
      onHand: 0,
      parLevel: 0,
      orderQty: 1,
      notes: '',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
    guardRule: 'data.keys().hasOnly([...]) rejects unknown keys',
  },
  {
    id: 6,
    name: 'ID Poisoning',
    pillar: 'Pillar 3 / Path Variable Hardening',
    operation: 'create',
    path: '/stores/userA/items/bad id with $$$ spaces',
    auth: { uid: 'userA', email_verified: true },
    expected: 'PERMISSION_DENIED',
    guardRule: "isValidId(itemId) -> matches('^[a-zA-Z0-9_\\\\-]+$') && size() <= 128",
  },
  {
    id: 7,
    name: 'Value Poisoning on Update',
    pillar: 'Pillar 2 / Validation Helper on Update',
    operation: 'update',
    path: '/stores/userA/items/sku-1',
    auth: { uid: 'userA', email_verified: true },
    payload: { orderQty: -50 },
    expected: 'PERMISSION_DENIED',
    guardRule: 'isValidItem(incoming(), storeId) -> isBoundedInt(data.orderQty, 0, 100000)',
  },
  {
    id: 8,
    name: 'Immutable Field Tampering',
    pillar: 'Immortal Field Rule',
    operation: 'update',
    path: '/stores/userA/items/sku-1',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userB', createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    guardRule: 'incoming().ownerId == existing().ownerId && incoming().createdAt == existing().createdAt',
  },
  {
    id: 9,
    name: 'Client Timestamp Spoofing',
    pillar: 'Temporal Integrity',
    operation: 'update',
    path: '/stores/userA/items/sku-1',
    auth: { uid: 'userA', email_verified: true },
    payload: { orderQty: 2, updatedAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    guardRule: 'incoming().updatedAt == request.time',
  },
  {
    id: 10,
    name: 'Array Exhaustion & Type Poisoning',
    pillar: 'Pillar 5 / Total Array Guarding',
    operation: 'update',
    path: '/stores/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      departments: Array.from({ length: 60 }, (_, i) => `CAT_${i}`),
    },
    expected: 'PERMISSION_DENIED',
    guardRule: 'data.departments.size() <= 50 && isNonEmptyString(data.departments[0], 120)',
  },
  {
    id: 11,
    name: 'Terminal State Violation on Logged Order',
    pillar: 'Terminal State Locking',
    operation: 'update',
    path: '/stores/userA/orders/ord-1',
    auth: { uid: 'userA', email_verified: true },
    payload: { status: 'draft', totalUnits: 0 },
    expected: 'PERMISSION_DENIED',
    guardRule: 'allow update: if false;',
  },
  {
    id: 12,
    name: 'Orphaned Order Line Creation',
    pillar: 'Pillar 7 / Atomicity Guarantee (existsAfter)',
    operation: 'create',
    path: '/stores/userA/orders/missing-order/lines/line-1',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      orderId: 'missing-order',
      itemId: 'sku-1',
      department: 'VAPES',
      brand: 'CALI 20K',
      fullName: 'Cali 20K L.A. Mint',
      flavor: 'L.A. Mint',
      quantity: 2,
    },
    expected: 'PERMISSION_DENIED',
    guardRule: 'existsAfter(/databases/$(database)/documents/stores/$(storeId)/orders/$(orderId))',
  },
];
