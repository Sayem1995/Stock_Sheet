/**
 * Phase 0: Payload-First Security TDD specification for StockSheet Firestore rules.
 * Documents and validates all 12 adversarial ("Dirty Dozen") payloads against
 * the blueprint schema constraints and Firestore security rules invariants,
 * including multi-member shared store team access and PII-isolated invitations.
 */

export interface AdversarialPayloadCase {
  id: number;
  name: string;
  pillar: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified: boolean } | null;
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
    guardRule: 'isVerifiedUser()',
  },
  {
    id: 2,
    name: 'Unverified Email Spoof on Invite',
    pillar: 'Verified Users & Email Spoofing Gate',
    operation: 'get',
    path: '/storeInvites/inv-1',
    auth: { uid: 'userB', email: 'staff@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
    guardRule: 'request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Cross-Tenant Catalog Theft (Non-Member)',
    pillar: 'Pillar 1 & 8 / Master Gate & Query Enforcer',
    operation: 'list',
    path: '/stores/userA/items',
    auth: { uid: 'userB', email: 'stranger@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
    guardRule: 'isVerifiedUser() && existing().ownerId == storeId && canAccessStore(storeId)',
  },
  {
    id: 4,
    name: 'Unauthorized Self-Membership Injection (No Invite)',
    pillar: 'Pillar 1 & 11 / Global Consistency Invariant',
    operation: 'create',
    path: '/stores/userA/members/userB',
    auth: { uid: 'userB', email: 'stranger@gmail.com', email_verified: true },
    payload: {
      storeId: 'userA',
      ownerId: 'userA',
      memberUid: 'userB',
      inviteId: 'fake-invite',
      role: 'member',
      displayName: 'Stranger',
    },
    expected: 'PERMISSION_DENIED',
    guardRule: 'hasMatchingInvite(storeId, incoming().inviteId)',
  },
  {
    id: 5,
    name: 'Invite Privilege Escalation & Ghost Field Injection',
    pillar: 'Pillar 2 / Anti-Update-Gap (hasOnly)',
    operation: 'update',
    path: '/storeInvites/inv-1',
    auth: { uid: 'userB', email: 'staff@gmail.com', email_verified: true },
    payload: {
      role: 'owner',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
    guardRule: 'isValidStoreInvite(incoming()) && affectedKeys().hasOnly([...])',
  },
  {
    id: 6,
    name: 'PII Blanket Read on Store Invites',
    pillar: 'Pillar 6 / PII Isolation',
    operation: 'list',
    path: '/storeInvites',
    auth: { uid: 'userC', email: 'other@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
    guardRule: 'existing().ownerId == request.auth.uid || existing().memberEmail == verifiedEmailLower()',
  },
  {
    id: 7,
    name: 'Identity Spoofing on Item Create',
    pillar: 'Pillar 2 / Identity Integrity',
    operation: 'create',
    path: '/stores/userA/items/sku-1',
    auth: { uid: 'userB', email: 'staff@gmail.com', email_verified: true },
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
    guardRule: 'data.ownerId == storeId',
  },
  {
    id: 8,
    name: 'ID Poisoning & Value Poisoning',
    pillar: 'Pillar 2 & 3 / Path Hardening & Bounds',
    operation: 'update',
    path: '/stores/userA/items/sku-1',
    auth: { uid: 'userA', email: 'owner@gmail.com', email_verified: true },
    payload: { orderQty: -50 },
    expected: 'PERMISSION_DENIED',
    guardRule: 'isValidItem(incoming(), storeId) -> isBoundedInt(data.orderQty, 0, 100000)',
  },
  {
    id: 9,
    name: 'Immutable Field & Timestamp Spoofing',
    pillar: 'Immortal Field & Temporal Integrity',
    operation: 'update',
    path: '/stores/userA/items/sku-1',
    auth: { uid: 'userA', email: 'owner@gmail.com', email_verified: true },
    payload: { ownerId: 'userB', updatedAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    guardRule: 'incoming().ownerId == existing().ownerId && incoming().updatedAt == request.time',
  },
  {
    id: 10,
    name: 'Tier 2 Member History Deletion Violation',
    pillar: 'Pillar 4 / Tiered Identity Logic',
    operation: 'delete',
    path: '/stores/userA/orders/ord-1',
    auth: { uid: 'userB', email: 'staff@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
    guardRule: 'allow delete: if isOwner(storeId) && ...',
  },
  {
    id: 11,
    name: 'Terminal State Violation on Logged Order',
    pillar: 'Terminal State Locking',
    operation: 'update',
    path: '/stores/userA/orders/ord-1',
    auth: { uid: 'userA', email: 'owner@gmail.com', email_verified: true },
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
    auth: { uid: 'userA', email: 'owner@gmail.com', email_verified: true },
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
