import { ClipboardList, History, LayoutGrid, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AppView } from '../types/inventory';

interface MobileBottomNavProps {
  activeView: AppView;
  totalOrderUnits: number;
  onSelectView: (view: AppView) => void;
  onQuickSearch: () => void;
}

type DockItemId = 'inventory' | 'orders' | 'history' | 'search';

const DOCK_ITEMS: Array<{ id: DockItemId; label: string; activeColor: string }> = [
  { id: 'inventory', label: 'Catalog', activeColor: 'text-indigo-700' },
  { id: 'orders', label: 'Orders', activeColor: 'text-rose-600' },
  { id: 'history', label: 'History', activeColor: 'text-emerald-700' },
  { id: 'search', label: 'Search', activeColor: 'text-indigo-700' },
];

export function MobileBottomNav({
  activeView,
  totalOrderUnits,
  onSelectView,
  onQuickSearch,
}: MobileBottomNavProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const shuffleTimerRef = useRef<number | null>(null);
  const dragPointerIdRef = useRef<number | null>(null);
  const lastXRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);

  const activeIndex = Math.max(
    0,
    DOCK_ITEMS.findIndex((item) => item.id === activeView)
  );

  // Float position in tab-index units (0 .. DOCK_ITEMS.length - 1)
  const [lensIndex, setLensIndex] = useState<number>(activeIndex);
  const [isDragging, setIsDragging] = useState(false);
  const [isShuffling, setIsShuffling] = useState(false);
  const [velocityStretch, setVelocityStretch] = useState(0);
  const [trackWidth, setTrackWidth] = useState<number>(0);

  // Keep track width synced cleanly on resize / mount
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => setTrackWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Sync lens smoothly whenever activeView changes externally
  useEffect(() => {
    if (isDragging) return;
    setLensIndex(activeIndex);
  }, [activeIndex, isDragging]);

  useEffect(() => {
    return () => {
      if (shuffleTimerRef.current !== null) {
        window.clearTimeout(shuffleTimerRef.current);
      }
    };
  }, []);

  const triggerShufflePulse = () => {
    if (shuffleTimerRef.current !== null) {
      window.clearTimeout(shuffleTimerRef.current);
    }
    setIsShuffling(true);
    shuffleTimerRef.current = window.setTimeout(() => {
      setIsShuffling(false);
      shuffleTimerRef.current = null;
    }, 340);
  };

  const clientXToFloatIndex = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return activeIndex;
    const rect = el.getBoundingClientRect();
    const slotW = rect.width / DOCK_ITEMS.length;
    if (slotW <= 0) return activeIndex;
    const raw = (clientX - rect.left - slotW / 2) / slotW;
    return Math.max(0, Math.min(DOCK_ITEMS.length - 1, raw));
  };

  const activateSlot = (idx: number) => {
    const clamped = Math.max(0, Math.min(DOCK_ITEMS.length - 1, Math.round(idx)));
    const target = DOCK_ITEMS[clamped];
    if (!target) return;

    if (target.id === 'search') {
      // Briefly glide the glass droplet over Search, then settle back on Catalog
      setLensIndex(clamped);
      triggerShufflePulse();
      onQuickSearch();
      window.setTimeout(() => {
        setLensIndex(0);
      }, 240);
      return;
    }

    setLensIndex(clamped);
    triggerShufflePulse();
    if (target.id !== activeView) {
      onSelectView(target.id);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = trackRef.current;
    if (!el) return;

    dragPointerIdRef.current = e.pointerId;
    lastXRef.current = e.clientX;
    lastTimeRef.current = performance.now();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events
    }

    if (shuffleTimerRef.current !== null) {
      window.clearTimeout(shuffleTimerRef.current);
      shuffleTimerRef.current = null;
    }

    const nextIdx = clientXToFloatIndex(e.clientX);
    setIsDragging(true);
    setIsShuffling(true);
    setVelocityStretch(0);
    setLensIndex(nextIdx);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || dragPointerIdRef.current !== e.pointerId) return;
    const now = performance.now();
    const dt = Math.max(8, now - lastTimeRef.current);
    const dx = e.clientX - lastXRef.current;
    const speed = Math.min(1, Math.abs(dx / dt) * 0.55);

    lastXRef.current = e.clientX;
    lastTimeRef.current = now;

    setVelocityStretch(speed);
    setLensIndex(clientXToFloatIndex(e.clientX));
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!isDragging || dragPointerIdRef.current !== e.pointerId) return;
    const el = trackRef.current;
    if (el) {
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }
    dragPointerIdRef.current = null;
    setIsDragging(false);
    setVelocityStretch(0);

    if (cancelled) {
      setLensIndex(activeIndex);
      setIsShuffling(false);
      return;
    }

    const targetIdx = Math.round(clientXToFloatIndex(e.clientX));
    activateSlot(targetIdx);
  };

  const slotWidth = trackWidth > 0 ? trackWidth / DOCK_ITEMS.length : 0;
  const translateX = slotWidth > 0 ? lensIndex * slotWidth : 0;
  const scaleX = isShuffling ? 1.1 + velocityStretch * 0.14 : 1;
  const scaleY = isShuffling ? 1.24 - velocityStretch * 0.08 : 1;

  return (
    <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 pointer-events-none">
      <nav
        aria-label="Mobile navigation"
        className="pointer-events-auto max-w-md mx-auto liquid-glass-dock rounded-full p-1.5 overflow-visible"
      >
        <div
          ref={trackRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
          style={{ touchAction: 'none' }}
          className="relative grid grid-cols-4 select-none"
        >
          {/* Floating Interactive Liquid Glass Droplet Lens */}
          <div
            aria-hidden="true"
            data-shuffling={isShuffling ? 'true' : 'false'}
            className={`liquid-glass-lens top-0 bottom-0 left-0 ${isShuffling ? 'z-20' : 'z-0'}`}
            style={{
              width: `${100 / DOCK_ITEMS.length}%`,
              transform:
                slotWidth > 0
                  ? `translate3d(${translateX}px, 0, 0) scale(${scaleX}, ${scaleY})`
                  : `translate3d(${lensIndex * 100}%, 0, 0) scale(${scaleX}, ${scaleY})`,
              transition: isDragging
                ? 'transform 45ms linear, background 180ms ease, box-shadow 180ms ease'
                : 'transform 340ms cubic-bezier(0.22, 1.28, 0.36, 1), background 240ms ease, box-shadow 240ms ease',
            }}
          />

          {DOCK_ITEMS.map((item, idx) => {
            const isSelected = item.id === activeView;
            const distance = Math.abs(lensIndex - idx);
            const proximity = Math.max(0, 1 - distance);
            const itemScale = isShuffling ? 1 + proximity * 0.12 : isSelected ? 1.03 : 1;

            return (
              <button
                key={item.id}
                type="button"
                data-glass="plain"
                onClick={(e) => {
                  // Keyboard / assistive activation (pointer interactions handled by track)
                  if (e.detail === 0) {
                    activateSlot(idx);
                  }
                }}
                aria-current={isSelected ? 'page' : undefined}
                aria-label={item.id === 'search' ? 'Search all products' : item.label}
                className={`relative z-10 min-h-[52px] px-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  proximity > 0.55 ? item.activeColor : 'text-slate-900/80'
                }`}
              >
                <span
                  className="flex flex-col items-center justify-center gap-0.5 will-change-transform"
                  style={{
                    transform: `scale(${itemScale})`,
                    transition: isDragging
                      ? 'transform 60ms linear'
                      : 'transform 260ms cubic-bezier(0.22, 1.25, 0.36, 1)',
                  }}
                >
                  {item.id === 'inventory' && (
                    <LayoutGrid
                      className="w-[21px] h-[21px]"
                      strokeWidth={proximity > 0.55 ? 2.4 : 2}
                      aria-hidden="true"
                    />
                  )}
                  {item.id === 'orders' && (
                    <span className="relative inline-flex items-center justify-center">
                      <ClipboardList
                        className="w-[21px] h-[21px]"
                        strokeWidth={proximity > 0.55 ? 2.4 : 2}
                        aria-hidden="true"
                      />
                      {totalOrderUnits > 0 && (
                        <span className="absolute -top-1.5 -right-3.5 min-w-[18px] h-[16px] px-1 rounded-full bg-rose-600/95 text-white font-mono text-[10px] font-bold tabular-nums flex items-center justify-center shadow-xs ring-1 ring-white/85">
                          {totalOrderUnits}
                        </span>
                      )}
                    </span>
                  )}
                  {item.id === 'history' && (
                    <History
                      className="w-[21px] h-[21px]"
                      strokeWidth={proximity > 0.55 ? 2.4 : 2}
                      aria-hidden="true"
                    />
                  )}
                  {item.id === 'search' && (
                    <Search
                      className="w-[21px] h-[21px]"
                      strokeWidth={proximity > 0.55 ? 2.4 : 2.1}
                      aria-hidden="true"
                    />
                  )}
                  <span className="leading-none whitespace-nowrap">{item.label}</span>
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
