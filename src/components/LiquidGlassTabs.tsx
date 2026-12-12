import { useEffect, useRef, useState } from 'react';

export interface LiquidGlassTabOption {
  id: string;
  label: string;
  badgeCount?: number;
  activeTextClass?: string;
}

interface LiquidGlassTabsProps {
  options: LiquidGlassTabOption[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel: string;
  columnsClass?: string;
  className?: string;
  compact?: boolean;
}

/**
 * Interactive sliding & draggable Liquid Glass segmented control.
 * Supports both tap-to-glide and press-and-slide "shuffling" with chromatic glass refraction.
 */
export function LiquidGlassTabs({
  options,
  activeId,
  onSelect,
  ariaLabel,
  columnsClass,
  className = '',
  compact = false,
}: LiquidGlassTabsProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const shuffleTimerRef = useRef<number | null>(null);
  const dragPointerIdRef = useRef<number | null>(null);
  const lastXRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);

  const activeIdx = Math.max(
    0,
    options.findIndex((opt) => opt.id === activeId)
  );

  const [lensRect, setLensRect] = useState<{ left: number; top: number; width: number; height: number } | null>(
    null
  );
  const [hoveredIdx, setHoveredIdx] = useState<number>(activeIdx);
  const [isDragging, setIsDragging] = useState(false);
  const [isShuffling, setIsShuffling] = useState(false);
  const [velocityStretch, setVelocityStretch] = useState(0);

  const measureTabRect = (idx: number) => {
    const track = trackRef.current;
    const btn = tabRefs.current[idx];
    if (!track || !btn) return null;
    const trackBox = track.getBoundingClientRect();
    const btnBox = btn.getBoundingClientRect();
    return {
      left: btnBox.left - trackBox.left,
      top: btnBox.top - trackBox.top,
      width: btnBox.width,
      height: btnBox.height,
    };
  };

  useEffect(() => {
    if (isDragging) return;
    setHoveredIdx(activeIdx);
    const update = () => {
      const next = measureTabRect(activeIdx);
      if (next) setLensRect(next);
    };
    update();
    const track = trackRef.current;
    if (!track) return;
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(track);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [activeIdx, options.length, isDragging]);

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
    }, 320);
  };

  const findNearestTabAtPoint = (clientX: number, clientY: number): number => {
    let bestIdx = activeIdx;
    let bestDist = Infinity;
    for (let i = 0; i < options.length; i++) {
      const btn = tabRefs.current[i];
      if (!btn) continue;
      const box = btn.getBoundingClientRect();
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      const dist = Math.hypot(clientX - cx, (clientY - cy) * 1.4);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const updateDragPosition = (clientX: number, clientY: number) => {
    const track = trackRef.current;
    if (!track) return;
    const trackBox = track.getBoundingClientRect();
    const nearest = findNearestTabAtPoint(clientX, clientY);
    const nearestRect = measureTabRect(nearest);
    if (!nearestRect) return;

    const clampedLeft = Math.max(
      0,
      Math.min(trackBox.width - nearestRect.width, clientX - trackBox.left - nearestRect.width / 2)
    );
    setHoveredIdx(nearest);
    setLensRect({
      left: clampedLeft,
      top: nearestRect.top,
      width: nearestRect.width,
      height: nearestRect.height,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const track = trackRef.current;
    if (!track) return;

    dragPointerIdRef.current = e.pointerId;
    lastXRef.current = e.clientX;
    lastTimeRef.current = performance.now();
    try {
      track.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }

    if (shuffleTimerRef.current !== null) {
      window.clearTimeout(shuffleTimerRef.current);
      shuffleTimerRef.current = null;
    }

    setIsDragging(true);
    setIsShuffling(true);
    setVelocityStretch(0);
    updateDragPosition(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || dragPointerIdRef.current !== e.pointerId) return;
    const now = performance.now();
    const dt = Math.max(8, now - lastTimeRef.current);
    const dx = e.clientX - lastXRef.current;
    const speed = Math.min(1, Math.abs(dx / dt) * 0.5);

    lastXRef.current = e.clientX;
    lastTimeRef.current = now;

    setVelocityStretch(speed);
    updateDragPosition(e.clientX, e.clientY);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!isDragging || dragPointerIdRef.current !== e.pointerId) return;
    const track = trackRef.current;
    if (track) {
      try {
        track.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }
    dragPointerIdRef.current = null;
    setIsDragging(false);
    setVelocityStretch(0);

    if (cancelled) {
      const resetRect = measureTabRect(activeIdx);
      if (resetRect) setLensRect(resetRect);
      setHoveredIdx(activeIdx);
      setIsShuffling(false);
      return;
    }

    const targetIdx = findNearestTabAtPoint(e.clientX, e.clientY);
    const targetOpt = options[targetIdx];
    const snapRect = measureTabRect(targetIdx);
    if (snapRect) setLensRect(snapRect);
    setHoveredIdx(targetIdx);
    triggerShufflePulse();
    if (targetOpt && targetOpt.id !== activeId) {
      onSelect(targetOpt.id);
    }
  };

  const scaleX = isShuffling ? 1.07 + velocityStretch * 0.12 : 1;
  const scaleY = isShuffling ? 1.18 - velocityStretch * 0.06 : 1;

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`liquid-glass-segmented p-1 overflow-visible ${className}`}
    >
      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        style={{ touchAction: 'none' }}
        className={`relative select-none ${columnsClass ?? 'inline-flex flex-wrap items-center gap-1'}`}
      >
        {/* Sliding & Shuffling Liquid Glass Droplet */}
        {lensRect && (
          <div
            aria-hidden="true"
            data-shuffling={isShuffling ? 'true' : 'false'}
            className={`liquid-glass-lens left-0 top-0 ${isShuffling ? 'z-20' : 'z-0'}`}
            style={{
              width: `${lensRect.width}px`,
              height: `${lensRect.height}px`,
              transform: `translate3d(${lensRect.left}px, ${lensRect.top}px, 0) scale(${scaleX}, ${scaleY})`,
              transition: isDragging
                ? 'transform 45ms linear, width 140ms ease, background 180ms ease, box-shadow 180ms ease'
                : 'transform 340ms cubic-bezier(0.22, 1.28, 0.36, 1), width 260ms cubic-bezier(0.22, 1.28, 0.36, 1), background 240ms ease, box-shadow 240ms ease',
            }}
          />
        )}

        {options.map((opt, idx) => {
          const isSelected = opt.id === activeId;
          const isHighlighted = isDragging ? hoveredIdx === idx : isSelected;
          return (
            <button
              key={opt.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              data-glass="plain"
              aria-selected={isSelected}
              onClick={(e) => {
                if (e.detail === 0) {
                  triggerShufflePulse();
                  onSelect(opt.id);
                }
              }}
              className={`relative z-10 inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                compact
                  ? 'px-3.5 min-h-[34px] sm:min-h-[30px] text-xs'
                  : 'px-3 min-h-[36px] sm:min-h-[34px] text-xs'
              } ${
                isHighlighted
                  ? opt.activeTextClass ?? 'text-slate-950'
                  : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              <span
                className="inline-flex items-center gap-1.5 will-change-transform"
                style={{
                  transform: isShuffling && isHighlighted ? 'scale(1.06)' : 'scale(1)',
                  transition: 'transform 220ms cubic-bezier(0.22, 1.25, 0.36, 1)',
                }}
              >
                <span className="truncate">{opt.label}</span>
                {opt.badgeCount !== undefined && opt.badgeCount > 0 && (
                  <span className="text-[10px] font-mono font-bold tabular-nums px-1.5 py-0.5 rounded-full bg-indigo-600/12 text-indigo-700 shrink-0">
                    {opt.badgeCount}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
