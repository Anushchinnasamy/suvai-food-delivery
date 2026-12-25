import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Horizontal swipe/scroll row with visible controls:
 * - circular gold/green glass arrow buttons overlaid at both edges
 *   (right shows while more content is ahead, left appears once
 *   scrolled; both hide at their end)
 * - smooth scroll by ~80% of the visible width
 * - mouse drag-to-scroll + native touch swipe, scroll-snap,
 *   hidden scrollbar, edge fade masks that follow scroll position
 * - keyboard accessible (real <button>s with aria-labels)
 * Colours resolve through the --suvai-* CSS variables, so both
 * heritage themes match and a stale Tailwind config can't break it.
 */
export function ScrollRow({
  children,
  label,
  className = '',
  innerClassName = '',
  resetKey,
}: {
  children: ReactNode;
  /** Accessible name, e.g. "Lunch picks" → "Scroll Lunch picks right". */
  label: string;
  className?: string;
  innerClassName?: string;
  /** When this changes, the row scrolls back to the start. */
  resetKey?: string | number;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const drag = useRef<{ startX: number; startScroll: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  const update = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setCanLeft(el.scrollLeft > 8);
    setCanRight(el.scrollLeft < max - 8);
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener('resize', update);
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [update, children]);

  useEffect(() => {
    scroller.current?.scrollTo({ left: 0, behavior: 'auto' });
    update();
  }, [resetKey, update]);

  const page = (dir: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };

  /* Mouse drag-to-scroll (touch uses native swipe). A real drag
     suppresses the click that follows, so cards don't open. */
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = scroller.current;
    if (!el) return;
    drag.current = { startX: e.clientX, startScroll: el.scrollLeft, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const el = scroller.current;
    const d = drag.current;
    if (!el || !d) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) > 6) {
      d.moved = true;
      setDragging(true);
      el.setPointerCapture?.(e.pointerId);
    }
    if (d.moved) el.scrollLeft = d.startScroll - dx;
  };
  const endDrag = () => {
    if (drag.current?.moved) {
      const suppress = (ev: MouseEvent) => { ev.preventDefault(); ev.stopPropagation(); };
      window.addEventListener('click', suppress, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', suppress, { capture: true }), 250);
    }
    drag.current = null;
    setDragging(false);
  };

  const fadeLeft = canLeft ? '56px' : '0px';
  const fadeRight = canRight ? '56px' : '0px';
  const mask = `linear-gradient(to right, transparent 0, black ${fadeLeft}, black calc(100% - ${fadeRight}), transparent 100%)`;

  const arrowStyle = (side: 'left' | 'right', visible: boolean): React.CSSProperties => ({
    position: 'absolute',
    top: '50%',
    [side]: '6px',
    transform: `translateY(-50%) scale(${visible ? 1 : 0.7})`,
    opacity: visible ? 1 : 0,
    pointerEvents: visible ? 'auto' : 'none',
    zIndex: 20,
    width: 44,
    height: 44,
    borderRadius: '999px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'rgb(var(--suvai-gold))',
    background: 'rgb(var(--suvai-surface) / 0.92)',
    border: '1.5px solid rgb(var(--suvai-gold) / 0.65)',
    boxShadow: '0 8px 24px rgba(0,0,0,.35), 0 0 0 4px rgb(var(--suvai-deep) / 0.12)',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
    cursor: 'pointer',
    transition: 'opacity .25s ease, transform .25s ease, background .2s ease',
  });

  return (
    <div className={`relative ${className}`}>
      <div
        ref={scroller}
        role="region"
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDragStart={(e) => e.preventDefault()}
        className={`no-scrollbar flex snap-x snap-proximity overflow-x-auto ${innerClassName}`}
        style={{
          scrollbarWidth: 'none',
          WebkitOverflowScrolling: 'touch',
          cursor: dragging ? 'grabbing' : 'grab',
          scrollBehavior: dragging ? 'auto' : 'smooth',
          maskImage: mask,
          WebkitMaskImage: mask,
          userSelect: dragging ? 'none' : undefined,
        }}
      >
        {children}
      </div>

      <button
        type="button"
        aria-label={`Scroll ${label} left`}
        aria-hidden={!canLeft}
        tabIndex={canLeft ? 0 : -1}
        onClick={() => page(-1)}
        style={arrowStyle('left', canLeft)}
        className="scroll-row-arrow"
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={`Scroll ${label} right`}
        aria-hidden={!canRight}
        tabIndex={canRight ? 0 : -1}
        onClick={() => page(1)}
        style={arrowStyle('right', canRight)}
        className="scroll-row-arrow"
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
        </svg>
      </button>
    </div>
  );
}
