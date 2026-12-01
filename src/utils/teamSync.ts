import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { sanitizeDocId } from './firestoreSync';

export interface StoreInviteRecord {
  id: string;
  storeId: string;
  ownerId: string;
  ownerName: string;
  memberEmail: string;
  memberName: string;
  memberUid: string;
  role: 'member';
  status: 'pending' | 'active';
}

export interface TeamInvitesCallbacks {
  onIncomingInvites: (invites: StoreInviteRecord[], ready: boolean) => void;
  onOutgoingInvites: (invites: StoreInviteRecord[]) => void;
  onMemberActivated?: (invite: StoreInviteRecord) => void;
}

const ACTIVE_STORE_PREF_PREFIX = 'stocksheet_active_store_v1_';

export function loadPreferredStoreId(userUid: string): string | null {
  try {
    return window.localStorage.getItem(`${ACTIVE_STORE_PREF_PREFIX}${userUid}`);
  } catch {
    return null;
  }
}

export function savePreferredStoreId(userUid: string, storeId: string): void {
  try {
    window.localStorage.setItem(`${ACTIVE_STORE_PREF_PREFIX}${userUid}`, storeId);
  } catch {
    // Ignore private mode storage errors
  }
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase().slice(0, 200);
}

export function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function fallbackHashHex(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const a = (h1 >>> 0).toString(16).padStart(8, '0');
  const b = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${a}${b}`;
}

async function buildInviteDocId(storeId: string, normalizedEmail: string): Promise<string> {
  let digestHex = '';
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(`${storeId}::${normalizedEmail}`);
      const buffer = await crypto.subtle.digest('SHA-256', encoded);
      digestHex = Array.from(new Uint8Array(buffer))
        .slice(0, 12)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    digestHex = '';
  }
  if (!digestHex) {
    digestHex = fallbackHashHex(`${storeId}::${normalizedEmail}`);
  }
  const safeStorePrefix = sanitizeDocId(storeId, 'store').slice(0, 28);
  return sanitizeDocId(`inv_${safeStorePrefix}_${digestHex}`, 'inv');
}

function clampLabel(raw: string, maxLen: number, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function parseInviteDoc(id: string, data: DocumentData): StoreInviteRecord | null {
  const storeId = typeof data.storeId === 'string' ? data.storeId : '';
  const ownerId = typeof data.ownerId === 'string' ? data.ownerId : '';
  const memberEmail = typeof data.memberEmail === 'string' ? data.memberEmail : '';
  if (!storeId || !ownerId || !memberEmail) return null;
  return {
    id,
    storeId,
    ownerId,
    ownerName: typeof data.ownerName === 'string' && data.ownerName.trim() ? data.ownerName : 'Store Owner',
    memberEmail,
    memberName: typeof data.memberName === 'string' ? data.memberName : '',
    memberUid: typeof data.memberUid === 'string' ? data.memberUid : '',
    role: 'member',
    status: data.status === 'active' ? 'active' : 'pending',
  };
}

/**
 * Ensures an invited user has an active /stores/{storeId}/members/{uid} document
 * and marks their invite as active in a single atomic batch.
 */
export async function activateStoreMembership(
  user: User,
  invite: StoreInviteRecord
): Promise<boolean> {
  if (invite.storeId === user.uid) return false;
  const memberRef = doc(db, 'stores', invite.storeId, 'members', user.uid);
  const inviteRef = doc(db, 'storeInvites', invite.id);
  const displayName = clampLabel(user.displayName || invite.memberName || '', 120, '');

  try {
    const existingMember = await getDoc(memberRef);
    const needsMemberCreate = !existingMember.exists();
    const needsInviteActivate = invite.status !== 'active' || invite.memberUid !== user.uid;

    if (!needsMemberCreate && !needsInviteActivate) {
      return false;
    }

    const batch = writeBatch(db);
    if (needsMemberCreate) {
      batch.set(memberRef, {
        storeId: invite.storeId,
        ownerId: invite.ownerId,
        memberUid: user.uid,
        inviteId: invite.id,
        role: 'member',
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (needsInviteActivate && invite.status === 'pending') {
      batch.update(inviteRef, {
        memberUid: user.uid,
        memberName: displayName || invite.memberName,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return true;
  } catch (error) {
    console.warn('Could not activate store membership:', error);
    return false;
  }
}

/**
 * Subscribes live to both incoming invites (stores this user can join) and
 * outgoing invites (team members invited to this user's own store).
 */
export function subscribeToTeamInvites(
  user: User,
  callbacks: TeamInvitesCallbacks
): () => void {
  const myEmail = normalizeEmail(user.email || '');
  let cancelled = false;
  const activatingIds = new Set<string>();

  const unsubscribers: Array<() => void> = [];

  if (myEmail) {
    const incomingQ = query(
      collection(db, 'storeInvites'),
      where('memberEmail', '==', myEmail)
    );
    unsubscribers.push(
      onSnapshot(
        incomingQ,
        (snapshot) => {
          if (cancelled) return;
          const list: StoreInviteRecord[] = [];
          snapshot.forEach((docSnap) => {
            const parsed = parseInviteDoc(docSnap.id, docSnap.data());
            if (parsed && parsed.storeId !== user.uid) {
              list.push(parsed);
            }
          });
          list.sort((a, b) => a.ownerName.localeCompare(b.ownerName));

          const pendingToActivate = list.filter(
            (inv) => (inv.status === 'pending' || inv.memberUid !== user.uid) && !activatingIds.has(inv.id)
          );

          if (pendingToActivate.length === 0) {
            callbacks.onIncomingInvites(list, true);
            return;
          }

          void (async () => {
            const resolvedList: StoreInviteRecord[] = [];
            for (const inv of list) {
              const needsActivation = inv.status === 'pending' || inv.memberUid !== user.uid;
              if (!needsActivation) {
                resolvedList.push(inv);
                continue;
              }
              if (activatingIds.has(inv.id)) {
                resolvedList.push(inv);
                continue;
              }
              activatingIds.add(inv.id);
              try {
                const activated = await activateStoreMembership(user, inv);
                if (activated) {
                  const activeRecord: StoreInviteRecord = {
                    ...inv,
                    memberUid: user.uid,
                    status: 'active',
                  };
                  resolvedList.push(activeRecord);
                  if (!cancelled) {
                    callbacks.onMemberActivated?.(activeRecord);
                  }
                } else {
                  resolvedList.push(inv);
                }
              } finally {
                activatingIds.delete(inv.id);
              }
            }
            if (!cancelled) {
              callbacks.onIncomingInvites(resolvedList, true);
            }
          })();
        },
        (error) => {
          console.warn('Incoming store invites listener warning:', error);
          if (!cancelled) {
            callbacks.onIncomingInvites([], true);
          }
        }
      )
    );
  } else {
    callbacks.onIncomingInvites([], true);
  }

  const outgoingQ = query(
    collection(db, 'storeInvites'),
    where('ownerId', '==', user.uid)
  );
  unsubscribers.push(
    onSnapshot(
      outgoingQ,
      (snapshot) => {
        if (cancelled) return;
        const list: StoreInviteRecord[] = [];
        snapshot.forEach((docSnap) => {
          const parsed = parseInviteDoc(docSnap.id, docSnap.data());
          if (parsed) list.push(parsed);
        });
        list.sort((a, b) => a.memberEmail.localeCompare(b.memberEmail));
        callbacks.onOutgoingInvites(list);
      },
      (error) => {
        console.warn('Outgoing store invites listener warning:', error);
      }
    )
  );

  return () => {
    cancelled = true;
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

/**
 * Invites a store team member by their Google email address so they can sign in
 * with their own Google account and access this store in real time.
 */
export async function inviteStoreMember(
  ownerUser: User,
  rawEmail: string,
  rawLabel = ''
): Promise<StoreInviteRecord> {
  const memberEmail = normalizeEmail(rawEmail);
  if (!isValidEmailAddress(memberEmail)) {
    throw new Error('Please enter a valid Google email address.');
  }

  const ownerEmail = normalizeEmail(ownerUser.email || '');
  if (ownerEmail && memberEmail === ownerEmail) {
    throw new Error('You already own this store — enter a teammate’s email instead.');
  }

  const inviteId = await buildInviteDocId(ownerUser.uid, memberEmail);
  const invitePath = `storeInvites/${inviteId}`;
  const inviteRef = doc(db, 'storeInvites', inviteId);
  const ownerName = clampLabel(ownerUser.displayName || ownerEmail || 'Store Owner', 120, 'Store Owner');
  const memberName = clampLabel(rawLabel, 120, '');

  try {
    await setDoc(inviteRef, {
      storeId: ownerUser.uid,
      ownerId: ownerUser.uid,
      ownerName,
      memberEmail,
      memberName,
      memberUid: '',
      role: 'member',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, invitePath);
  }

  return {
    id: inviteId,
    storeId: ownerUser.uid,
    ownerId: ownerUser.uid,
    ownerName,
    memberEmail,
    memberName,
    memberUid: '',
    role: 'member',
    status: 'pending',
  };
}

/**
 * Revokes a team member's access immediately by deleting both their invite
 * and their /stores/{ownerUid}/members/{memberUid} document.
 */
export async function removeStoreMember(
  ownerUid: string,
  invite: StoreInviteRecord
): Promise<void> {
  const invitePath = `storeInvites/${invite.id}`;
  try {
    if (invite.memberUid) {
      const memberRef = doc(db, 'stores', ownerUid, 'members', invite.memberUid);
      await deleteDoc(memberRef).catch(() => {});
    }
    await deleteDoc(doc(db, 'storeInvites', invite.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, invitePath);
  }
}

/**
 * Allows a team member to leave a shared store cleanly.
 */
export async function leaveSharedStore(
  memberUid: string,
  invite: StoreInviteRecord
): Promise<void> {
  const invitePath = `storeInvites/${invite.id}`;
  try {
    const memberRef = doc(db, 'stores', invite.storeId, 'members', memberUid);
    await deleteDoc(memberRef).catch(() => {});
    await deleteDoc(doc(db, 'storeInvites', invite.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, invitePath);
  }
}
