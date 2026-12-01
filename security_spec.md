# StockSheet Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Single-Owner Store Isolation**: Every store workspace `/stores/{storeId}` belongs strictly to the verified authenticated user whose UID equals `storeId` and `ownerId`. No user can read, list, create, update, or delete another user's store or subcollections.
2. **Master Gate Relational Sync**: No item, custom subcategory, order, or order line can be created, read, updated, or deleted unless its parent `/stores/{storeId}` exists (or is created atomically in the same batch via `existsAfter`) and belongs to `request.auth.uid`.
3. **Immutable Order History (Terminal State Locking)**: Logged order records (`/stores/{storeId}/orders/{orderId}`) have terminal status `'logged'` and cannot be updated after creation. Order line items (`/lines/{lineId}`) require their parent order to exist atomically (`existsAfter`) and cannot be modified after creation.
4. **Strict Schema & Bounds**: Every document enforces exact required and allowed keys (`hasAll` + `hasOnly`), strict types, integer range limits, string `.size()` limits, regex-validated document IDs (`^[a-zA-Z0-9_\-]+$`), bounded arrays (`departments <= 50`, `brands <= 300`), and server-enforced timestamps (`request.time`).
5. **Verified Identity Only**: All read and write operations require `request.auth != null && request.auth.token.email_verified == true`.
6. **Zero-Trust List Queries**: Every `allow list` rule enforces `storeId == request.auth.uid && resource.data.ownerId == request.auth.uid` without calling `get()` or `exists()`.
7. **Live Order Mirror Integrity**: `/stores/{storeId}/liveOrder/{docId}` only permits `docId == 'current'`, denies `list` and `delete`, requires parent store ownership (`storeExistsForOwner` / `storeExistsAfterForOwner`), validates `quantities` is a map bounded to `<= 1000` entries, and enforces server `request.time` timestamps.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Read or write `/stores/userA/items/sku-1` or `/stores/userA/liveOrder/current` with `auth == null`.
2. **Unverified Email Spoof**: Write `/stores/userA` with `auth.uid == 'userA'` and `auth.token.email_verified == false`.
3. **Cross-Tenant Theft**: User B (`uid == 'userB'`) attempts `get` or `list` on `/stores/userA/items` or `/stores/userA/liveOrder/current`.
4. **Identity Spoofing on Create**: User A creates `/stores/userA/items/sku-1` or `/stores/userA/liveOrder/current` with `ownerId: 'userB'`.
5. **Shadow / Ghost Field Injection**: User A creates `/stores/userA/items/sku-1` or `/stores/userA/liveOrder/current` with valid fields plus extra key `isAdmin: true`.
6. **ID Poisoning**: User A creates `/stores/userA/items/bad id with spaces and $$$`, an ID longer than 128 characters, or `/stores/userA/liveOrder/not-current`.
7. **Value Poisoning on Update**: User A updates `orderQty` on `/stores/userA/items/sku-1` to `"999"` (string) or `-5` (negative) or `9999999` (above max 100000), or updates `liveOrder/current.quantities` to a non-map `"invalid"`.
8. **Immutable Field Tampering**: User A updates `/stores/userA/items/sku-1` or `/stores/userA/liveOrder/current` attempting to modify `createdAt` or `ownerId`.
9. **Client Timestamp Spoofing**: User A creates or updates an item or `liveOrder/current` with a client-supplied timestamp instead of `request.time`.
10. **Array Exhaustion / Type Poisoning**: User A writes `/stores/userA` with `departments` containing > 50 elements or non-string element `[123]`.
11. **Terminal State Violation (Order Tampering)**: User A attempts to `update` an already logged order `/stores/userA/orders/ord-1` or change `status` from `'logged'`.
12. **Orphaned Order Line**: User A attempts to create `/stores/userA/orders/nonexistent-ord/lines/line-1` without the parent order existing in the database or batch.
