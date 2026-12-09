import { useId, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { docNavGroups } from './docNav';

// The group label shared by the sidebar, the phone menu and the "On this page" list.
export const NAV_LABEL = 'text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-gray-500';

// One rail, two densities: the desktop sidebar is a quiet 32px list, the phone menu gets 44px rows for a
// thumb. The text never moves on hover (a sideways nudge made the labels jitter as the pointer travelled
// down the list): a faint surface answers the pointer, and the current page wears the sliding indicator.
const linkClass = (isActive: boolean, roomy: boolean): string =>
  cn(
    'relative ml-2 block rounded-md px-3 transition-colors duration-200 ease-[var(--ease-smooth)]',
    roomy ? 'py-2.5 text-[0.95rem]' : 'py-1.5 text-sm',
    isActive ? 'font-medium text-foreground' : 'text-gray-400 hover:bg-foreground/[0.04] hover:text-foreground'
  );

interface Indicator {
  top: number;
  height: number;
}

// Where the current page's link sits inside the list, for the indicator to slide to. Null when no link
// is current (a route outside the table of contents): the indicator then fades out where it stood.
const measure = (root: HTMLElement | null): Indicator | null => {
  const active = root?.querySelector<HTMLElement>('a[aria-current="page"]');

  if (!active) return null;

  return { top: active.offsetTop, height: active.offsetHeight };
};

interface DocNavListProps {
  roomy?: boolean;
  // Lets the phone menu close itself as a page is picked.
  onNavigate?: () => void;
}

// Plain links on purpose, no view transition: between sibling doc pages the sidebar should hold still
// while only the reading column changes. A whole-page cross-fade made the rail itself jump. The one
// thing that moves is the indicator, gliding from the page you left to the page you opened.
export const DocNavList = ({ roomy = false, onNavigate }: DocNavListProps) => {
  const idPrefix = useId();
  const { pathname } = useLocation();
  const rootRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<Indicator | null>(null);
  // The first placement lands without a glide: sliding in from the top of the list on load reads as a glitch.
  const [settled, setSettled] = useState(false);

  useLayoutEffect(() => {
    setIndicator((previous) => measure(rootRef.current) ?? previous);
  }, [pathname]);

  useLayoutEffect(() => {
    if (!indicator || settled) return () => {};

    const frame = requestAnimationFrame(() => {
      setSettled(true);
    });

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [indicator, settled]);

  const current = docNavGroups.some((group) => group.items.some((item) => isCurrent(item, pathname)));

  return (
    <div ref={rootRef} className={cn('relative', roomy ? 'space-y-5' : 'space-y-7')}>
      {indicator ? (
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 motion-reduce:transition-none',
            settled &&
              'transition-[transform,height,opacity] duration-[420ms] ease-[var(--ease-out-expo)] motion-reduce:duration-0',
            current ? 'opacity-100' : 'opacity-0'
          )}
          style={{ height: indicator.height, transform: `translateY(${indicator.top}px)` }}
        >
          {/* The lit segment of the rail, the same 1px as the rail it sits on. */}
          <span className="absolute inset-y-1 left-0 w-px rounded-full bg-brand-500" />
          <span className="absolute inset-y-0 left-2 right-0 rounded-md bg-brand-500/10 ring-1 ring-inset ring-brand-500/15" />
        </div>
      ) : null}
      {docNavGroups.map((group, index) => {
        const labelId = `${idPrefix}-group-${index}`;

        return (
          <div key={group.label}>
            <p id={labelId} className={cn(NAV_LABEL, 'mb-2.5')}>
              {group.label}
            </p>
            <ul aria-labelledby={labelId} className="space-y-px border-l border-divider">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) => linkClass(isActive, roomy)}
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
};

// The same match NavLink makes, for knowing whether any entry is current without reading the DOM.
const isCurrent = (item: { to: string; end?: boolean }, pathname: string): boolean => {
  const path = pathname.replace(/\/+$/, '') || '/';

  if (item.end) return path === item.to;

  return path === item.to || path.startsWith(`${item.to}/`);
};
