import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  LogOut,
  MailPlus,
  ShieldCheck,
  Store,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  isValidEmailAddress,
  normalizeEmail,
  type StoreInviteRecord,
} from '../utils/teamSync';

interface StoreTeamModalProps {
  open: boolean;
  user: User;
  activeStoreId: string;
  activeStoreOwnerName: string;
  isStoreOwner: boolean;
  outgoingInvites: StoreInviteRecord[];
  incomingInvites: StoreInviteRecord[];
  onClose: () => void;
  onInviteMember: (email: string, name: string) => Promise<void>;
  onRemoveMember: (invite: StoreInviteRecord) => Promise<void>;
  onSwitchStore: (storeId: string) => void;
  onLeaveSharedStore: (invite: StoreInviteRecord) => Promise<void>;
}

export function StoreTeamModal({
  open,
  user,
  activeStoreId,
  activeStoreOwnerName,
  isStoreOwner,
  outgoingInvites,
  incomingInvites,
  onClose,
  onInviteMember,
  onRemoveMember,
  onSwitchStore,
  onLeaveSharedStore,
}: StoreTeamModalProps) {
  const [emailInput, setEmailInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!open) return null;

  const myEmail = user.email || '';
  const activeSharedInvite = incomingInvites.find((inv) => inv.storeId === activeStoreId) ?? null;

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const normalized = normalizeEmail(emailInput);
    if (!isValidEmailAddress(normalized)) {
      setFormError('Enter a valid Google email address (e.g. staff@gmail.com).');
      return;
    }
    if (normalized === normalizeEmail(myEmail)) {
      setFormError('That is your own account. Enter your teammate’s Google email.');
      return;
    }
    if (outgoingInvites.some((inv) => inv.memberEmail === normalized)) {
      setFormError('This team member is already invited to your store.');
      return;
    }

    setSubmitting(true);
    try {
      await onInviteMember(normalized, nameInput.trim());
      setEmailInput('');
      setNameInput('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add team member.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyMyEmail = () => {
    if (!myEmail) return;
    void navigator.clipboard?.writeText(myEmail).then(() => {
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 2000);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="store-team-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-lg max-h-[90vh] flex flex-col ios-glass-modal border border-white/90 rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/75 flex items-center justify-between gap-3 shrink-0 bg-white/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Users className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="store-team-modal-title"
                className="text-base font-bold text-slate-900 truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Store Team & Access
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Each person signs in with their own Google account
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close store team dialog"
            className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-white/80 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Active Workspace Switcher (Shown whenever user has access to any shared store) */}
          {incomingInvites.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Active Store Workspace
              </h3>
              <div className="space-y-1.5">
                {incomingInvites.map((inv) => {
                  const isCurrent = activeStoreId === inv.storeId;
                  return (
                    <div
                      key={inv.id}
                      className={`flex items-center justify-between gap-2 p-3 rounded-2xl border transition-all ${
                        isCurrent
                          ? 'bg-indigo-50/90 border-indigo-300 shadow-xs'
                          : 'bg-white/70 border-white/85'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSwitchStore(inv.storeId)}
                        className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                      >
                        <Store
                          className={`w-4 h-4 shrink-0 ${
                            isCurrent ? 'text-indigo-600' : 'text-slate-500'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {inv.ownerName}&apos;s Store
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {isCurrent ? 'Connected live (Team Member)' : 'Tap to switch to this shared store'}
                          </p>
                        </div>
                      </button>

                      {isCurrent && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-100/90 rounded-lg shrink-0">
                          <Check className="w-3 h-3" aria-hidden="true" />
                          Active
                        </span>
                      )}
                    </div>
                  );
                })}

                <div
                  className={`flex items-center justify-between gap-2 p-3 rounded-2xl border transition-all ${
                    isStoreOwner
                      ? 'bg-indigo-50/90 border-indigo-300 shadow-xs'
                      : 'bg-white/70 border-white/85'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSwitchStore(user.uid)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                  >
                    <ShieldCheck
                      className={`w-4 h-4 shrink-0 ${
                        isStoreOwner ? 'text-indigo-600' : 'text-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        My Store ({user.displayName?.split(' ')[0] || 'Owner'})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {isStoreOwner ? 'Connected live (Store Owner)' : 'Tap to switch to your own store'}
                      </p>
                    </div>
                  </button>

                  {isStoreOwner && (
                    <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-100/90 rounded-lg shrink-0">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      Active
                    </span>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* If viewing a shared store as a team member */}
          {!isStoreOwner && activeSharedInvite ? (
            <section className="p-4 rounded-2xl bg-white/75 border border-white/90 space-y-3">
              <div className="flex items-start gap-2.5">
                <UserCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">
                    Connected to {activeStoreOwnerName}&apos;s Store
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Every quantity, item, and order you update here syncs in real time with the store owner and all other store members.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={busyId === activeSharedInvite.id}
                onClick={async () => {
                  setBusyId(activeSharedInvite.id);
                  try {
                    await onLeaveSharedStore(activeSharedInvite);
                  } finally {
                    setBusyId(null);
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 min-h-[40px] text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 rounded-xl transition-colors disabled:opacity-60"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{busyId === activeSharedInvite.id ? 'Leaving...' : 'Leave This Shared Store'}</span>
              </button>
            </section>
          ) : (
            <>
              {/* Owner Section: Invite a Store Member */}
              <section className="space-y-3">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Add Store Member
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Enter a teammate&apos;s Google email. When they open StockSheet and sign in with <strong>their own</strong> Google account, your live catalog and order list load automatically.
                  </p>
                </div>

                <form onSubmit={handleInviteSubmit} noValidate className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="email"
                      value={emailInput}
                      onChange={(e) => {
                        setEmailInput(e.target.value);
                        setFormError('');
                      }}
                      placeholder="member@gmail.com"
                      aria-label="Team member Google email"
                      className="w-full px-3.5 min-h-[42px] text-sm ios-glass-input rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="Name (optional, e.g. Sam)"
                      aria-label="Team member name"
                      maxLength={80}
                      className="w-full px-3.5 min-h-[42px] text-sm ios-glass-input rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  {formError && (
                    <p role="alert" className="text-xs font-medium text-rose-700 px-1">
                      {formError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 min-h-[42px] text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    <MailPlus className="w-4 h-4" aria-hidden="true" />
                    <span>{submitting ? 'Adding Member...' : 'Add Team Member'}</span>
                  </button>
                </form>
              </section>

              {/* Current Team Roster */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Members With Access ({outgoingInvites.length})
                  </h3>
                </div>

                {outgoingInvites.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-white/55 border border-white/80 text-center text-xs text-slate-500">
                    Only you currently have access to this store. Add a teammate&apos;s Google email above to share live ordering without sharing your password.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {outgoingInvites.map((invite) => (
                      <div
                        key={invite.id}
                        className="flex items-center justify-between gap-2.5 p-3 rounded-2xl bg-white/75 border border-white/90"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {invite.memberName || invite.memberEmail}
                            </p>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                invite.status === 'active'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {invite.status === 'active' ? 'Connected' : 'Waiting for sign-in'}
                            </span>
                          </div>
                          {invite.memberName && (
                            <p className="text-xs text-slate-500 truncate">{invite.memberEmail}</p>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={busyId === invite.id}
                          onClick={async () => {
                            setBusyId(invite.id);
                            try {
                              await onRemoveMember(invite);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          aria-label={`Remove ${invite.memberEmail} from store`}
                          className="inline-flex items-center gap-1 px-2.5 min-h-[34px] text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors shrink-0 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Helper card for joining someone else's store */}
              {incomingInvites.length === 0 && myEmail && (
                <section className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/70 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800">
                      Joining another owner&apos;s store?
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Ask them to add <span className="font-mono text-slate-700">{myEmail}</span> in Store Team.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyMyEmail}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[34px] text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors shrink-0"
                  >
                    {copiedEmail ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy Email</span>
                      </>
                    )}
                  </button>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
