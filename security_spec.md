# StockSheet Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Owner & Verified Team Member Isolation**: Every store workspace `/stores/{storeId}` belongs to its owner (`ownerId == storeId`). Only the store owner OR an active verified member recorded in `/stores/{storeId}/members/{request.auth.uid}` can access the store and its subcollections. Revoking a member document immediately and synchronously cuts off all subcollection access.
2. **Master Gate Relational Sync**: No item, custom subcategory, liveOrder, order, order line, or member doc can be created, read, updated, or deleted unless its parent `/stores/{storeId}` exists (or is created atomically in the same batch via `existsAfter`).
3. **Invite-Backed Membership & PII Isolation**: Email invitations live in `/storeInvites/{inviteId}` and are strictly readable (`get`/`list`) ONLY by the store owner (`existing().ownerId == request.auth.uid`) or the exact invited verified user (`existing().memberEmail == request.auth.token.email.lower()`). No user can create a `/stores/{storeId}/members/{memberUid}` record without a matching `/storeInvites/{inviteId}` issued by the store owner for their verified email, and activating an invite requires atomic batch creation of the member doc (`existsAfter`). Member documents store no email PII.
4. **Tiered Identity Logic**: Store owners (Tier 1) have full administrative control including inviting/removing team members, managing store metadata, and deleting logged order history. Store members (Tier 2) can view and collaborate on catalog items, subcategories, live order quantities, and logging completed orders, but cannot invite/remove other members, escalate roles, or delete logged order history.
5. **Immutable Order History (Terminal State Locking)**: Logged order records (`/stores/{storeId}/orders/{orderId}`) have terminal status `'logged'` and cannot be updated after creation. Order line items (`/lines/{lineId}`) require their parent order to exist atomically (`existsAfter`) and cannot be modified after creation.
6. **Strict Schema & Bounds**: Every document enforces exact required and allowed keys (`hasAll` + `hasOnly`), strict types, integer range limits, string `.size()` limits, regex-validated document IDs (`^[a-zA-Z0-9_\-]+$`), bounded arrays (`departments <= 50`, `brands <= 300`), and server-enforced timestamps (`request.time`).
7. **Verified Identity Only**: All read and write operations require `request.auth != null && request.auth.token.email_verified == true`.
8. **Live Order Mirror Integrity**: `/stores/{storeId}/liveOrder/{docId}` only permits `docId == 'current'`, denies `list` and `delete`, requires parent store membership/ownership, validates `quantities` is a map bounded to `<= 1000` entries, and enforces server `request.time` timestamps.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Read or write `/stores/userA/items/sku-1`, `/stores/userA/liveOrder/current`, or `/storeInvites/inv-1` with `auth == null`.
2. **Unverified Email Spoof**: User claims invited email `staff@gmail.com` with `auth.token.email_verified == false` to read `/storeInvites/inv-1` or join `/stores/userA/members/userB`.
3. **Cross-Tenant Theft**: Non-member User B (`uid == 'userB'`) attempts `get` or `list` on `/stores/userA/items`, `/stores/userA/liveOrder/current`, or `/storeInvites` belonging to another email.
4. **Unauthorized Self-Membership Injection**: User B attempts to create `/stores/userA/members/userB` without a valid owner-issued `/storeInvites/{inviteId}` matching User B's verified email.
5. **Invite Privilege Escalation / Role Spoofing**: Invited User B tries to update `/storeInvites/inv-1` with `role: 'owner'`, `ownerId: 'userB'`, or extra ghost field `isAdmin: true`.
6. **Member Revocation Bypass**: After Owner A deletes `/stores/userA/members/userB`, User B attempts to update `/stores/userA/liveOrder/current` or `/stores/userA/items/sku-1`.
7. **PII Blanket Read on Store Invites**: User C (`other@gmail.com`) attempts `get` or `list` on `/storeInvites` to harvest store member emails.
8. **Identity Spoofing on Create**: User A or Member B creates `/stores/userA/items/sku-1` with `ownerId: 'userB'` instead of `storeId`.
9. **ID Poisoning & Value Poisoning**: Create `/stores/userA/items/bad id $$$` or update `orderQty` to `-50` / `"999"` / `9999999` or `liveOrder/current.quantities` to a non-map.
10. **Immutable Field & Timestamp Spoofing**: Attempt to modify `createdAt` or `ownerId`, or send a client timestamp instead of `request.time`.
11. **Tier 2 History Deletion Violation**: Active store member User B attempts to `delete` logged order history `/stores/userA/orders/ord-1` (owner-only).
12. **Terminal State & Orphaned Line Violation**: Attempt to `update` a logged order `/stores/userA/orders/ord-1`, or create an orphaned order line without parent order `existsAfter`.
