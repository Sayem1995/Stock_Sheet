import type { User } from 'firebase/auth';
import { Check, ChevronDown, Cloud, Copy, LogOut, Menu, Mic, Plus, RefreshCw, Upload, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AppView } from '../types/inventory';
import { getDepartmentTheme } from '../utils/departmentTheme';

interface TopBarProps {
  activeView: AppView;
  selectedDepartment: string;
  selectedBrand: string;
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  activeStoreId: string | null;
  activeStoreLabel: string;
  isSharedStore: boolean;
  teamCount: number;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow: () => void;
  onOpenTeam: () => void;
  onOpenMobileMenu: () => void;
  onOpenVoiceAssistant: () => void;
  onOpenImport: () => void;
  onOpenAddItem: () => void;
}

export function TopBar({
  activeView,
  selectedDepartment,
  selectedBrand,
  user,
  authReady,
  signingIn,
  activeStoreId,
  activeStoreLabel,
  isSharedStore,
  teamCount,
  onSignIn,
  onSignOut,
  onSyncNow,
  onOpenTeam,
  onOpenMobileMenu,
  onOpenVoiceAssistant,
  onOpenImport,
  onOpenAddItem,
}: TopBarProps) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [copiedStoreId, setCopiedStoreId] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [accountMenuOpen]);

  const activeTheme =
    selectedDepartment !== 'ALL' ? getDepartmentTheme(selectedDepartment) : null;

  const mobileLabel =
    activeView === 'inventory'
      ? selectedBrand !== 'ALL'
        ? selectedBrand
        : selectedDepartment === 'ALL'
          ? 'All Categories'
          : selectedDepartment
      : activeView === 'orders'
        ? 'Order List'
        : 'Order History';

  const userInitial = (user?.displayName || user?.email || 'U').trim().charAt(0).toUpperCase();

  return (
    <header className="relative z-30 h-14 ios-glass-bar border-b px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open categories and navigation menu"
          className="lg:hidden min-w-[40px] min-h-[40px] -ml-1 inline-flex items-center justify-center text-slate-800 hover:text-slate-950 liquid-glass-btn border rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 shrink-0"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Mobile Active Category / View Trigger */}
        <button
          type="button"
          data-glass="plain"
          onClick={onOpenMobileMenu}
          aria-label="Switch category or subcategory"
          className="lg:hidden inline-flex items-center gap-1.5 min-w-0 min-h-[40px] px-2 rounded-full text-left hover:bg-white/45 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          {activeView === 'inventory' && activeTheme && (
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/80 ${activeTheme.swatchBg}`}
              aria-hidden="true"
            />
          )}
          <span
            className="text-sm font-bold tracking-tight text-slate-900 truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {mobileLabel}
          </span>
          {activeView === 'inventory' && (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          )}
        </button>

        {/* Desktop Breadcrumb */}
        <div className="hidden lg:flex items-center gap-2 text-sm min-w-0">
          <span className="text-slate-500 whitespace-nowrap shrink-0">
            {activeView === 'inventory'
              ? 'Order Catalog'
              : activeView === 'orders'
                ? 'Order List'
                : 'Order History'}
          </span>
          <span className="text-slate-400/80 shrink-0" aria-hidden="true">
            /
          </span>
          {activeView === 'inventory' ? (
            <>
              <span
                className={`inline-flex items-center gap-2 font-semibold truncate ${
                  selectedBrand === 'ALL'
                    ? activeTheme
                      ? activeTheme.accentText
                      : 'text-slate-900'
                    : 'text-slate-600'
                }`}
              >
                {activeTheme && (
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/80 ${activeTheme.swatchBg}`}
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">
                  {selectedDepartment === 'ALL' ? 'All Categories' : selectedDepartment}
                </span>
              </span>
              {selectedBrand !== 'ALL' && (
                <>
                  <span className="text-slate-400/80 shrink-0" aria-hidden="true">
                    /
                  </span>
                  <h1 className="font-bold text-slate-900 truncate">{selectedBrand}</h1>
                </>
              )}
            </>
          ) : (
            <h1 className="font-bold text-slate-900 truncate">
              {activeView === 'orders' ? 'Active Purchase Order' : 'Past Orders'}
            </h1>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Cloud Sync / Google Account Control */}
        {authReady && (
          <div className="relative" ref={accountMenuRef}>
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((o) => !o)}
                  aria-label="Account and cloud sync menu"
                  aria-expanded={accountMenuOpen}
                  className="inline-flex items-center gap-1.5 px-2.5 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-slate-800 liquid-glass-btn border rounded-full transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 rounded-full object-cover ring-1 ring-white/80 shrink-0"
                    />
                  ) : (
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {userInitial}
                    </span>
                  )}
                  <span className="hidden md:inline max-w-[110px] truncate">
                    {user.displayName?.split(' ')[0] || 'Synced'}
                  </span>
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-64 p-2 bg-white/95 backdrop-blur-2xl border border-white/90 rounded-2xl shadow-xl z-50 space-y-1">
                    <div className="px-2.5 py-2 border-b border-slate-200/70 mb-1">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {user.displayName || 'Google Account'}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
                      <p className="text-[11px] font-semibold text-indigo-700 mt-1 truncate">
                        {isSharedStore ? `Shared: ${activeStoreLabel}` : activeStoreLabel}
                      </p>
                      {activeStoreId && (
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof navigator !== 'undefined' && navigator.clipboard) {
                              void navigator.clipboard.writeText(activeStoreId).then(() => {
                                setCopiedStoreId(true);
                                window.setTimeout(() => setCopiedStoreId(false), 1800);
                              });
                            }
                          }}
                          className="mt-1.5 w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-100/90 hover:bg-slate-200/80 text-[10px] font-mono text-slate-600 transition-colors"
                          title="Copy Store ID for server-side integrations"
                        >
                          <span className="truncate">Store ID: {activeStoreId}</span>
                          {copiedStoreId ? (
                            <Check className="w-3 h-3 shrink-0 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3 h-3 shrink-0 text-slate-500" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onOpenTeam();
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2.5 min-h-[36px] text-xs font-semibold text-indigo-900 bg-indigo-50/80 hover:bg-indigo-100/90 rounded-xl transition-colors"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Users className="w-3.5 h-3.5 shrink-0 text-indigo-600" aria-hidden="true" />
                        <span className="truncate">Store Team &amp; Access</span>
                      </span>
                      {teamCount > 0 && (
                        <span className="font-mono text-[11px] font-bold text-indigo-700 shrink-0">
                          {teamCount}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onSyncNow();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 min-h-[36px] text-xs font-semibold text-sky-900 bg-sky-50/80 hover:bg-sky-100/90 rounded-xl transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0 text-sky-600" aria-hidden="true" />
                      <span>Sync Orders Now</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onSignOut();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 min-h-[36px] text-xs font-semibold text-rose-700 bg-rose-50/75 hover:bg-rose-100/90 rounded-xl transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={onSignIn}
                aria-label="Sign in with Google to sync across devices"
                className="inline-flex items-center gap-1.5 px-3 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-sky-950 bg-sky-200/45 hover:bg-sky-200/65 border border-white/80 rounded-full transition-all whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                <Cloud className="w-3.5 h-3.5 shrink-0 text-sky-700" aria-hidden="true" />
                <span className="hidden sm:inline">{signingIn ? 'Signing in...' : 'Sign in to Sync'}</span>
                <span className="sm:hidden">{signingIn ? '...' : 'Sign in'}</span>
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onOpenVoiceAssistant}
          aria-label="Open Voice AI assistant to add products"
          className="inline-flex items-center gap-1.5 px-3 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-white bg-gradient-to-r from-indigo-500/85 via-fuchsia-500/85 to-sky-500/85 hover:brightness-105 rounded-full ring-1 ring-white/45 transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-500"
        >
          <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Voice AI</span>
        </button>

        <button
          type="button"
          onClick={onOpenImport}
          aria-label="Import Sheet"
          className="inline-flex items-center gap-1.5 px-3 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-slate-800 liquid-glass-btn border rounded-full transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Import Sheet</span>
        </button>

        <button
          type="button"
          onClick={onOpenAddItem}
          className={`inline-flex items-center gap-1.5 px-3.5 min-h-[40px] sm:min-h-[36px] text-xs font-semibold text-white rounded-full ring-1 ring-white/40 transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 ${
            activeTheme
              ? `${activeTheme.solidBg} ${activeTheme.solidHover} ${activeTheme.focusRing}`
              : 'bg-indigo-600/88 hover:bg-indigo-700/95 focus-visible:ring-indigo-500'
          }`}
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="hidden xs:inline sm:inline">Add Item</span>
          <span className="xs:hidden sm:hidden">Add</span>
        </button>
      </div>
    </header>
  );
}
