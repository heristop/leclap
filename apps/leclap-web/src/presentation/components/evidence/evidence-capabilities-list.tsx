import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Move, Palette, ShieldCheck, Volume2, type IconComponent } from '@/presentation/components/icons';
import { Reveal } from '@/presentation/components/home/reveal';
import { EVIDENCE_CAPABILITIES, type EvidenceCapabilityGroup } from './evidence-capabilities';

interface GroupLayout {
  icon: IconComponent;
  /** The tile's share of the bento: the cursor and the brand span the row, the sound and the privacy share one. */
  tile: string;
  /** The items' grid inside the tile. */
  grid: string;
  /** How many items sit in a row from `sm`, `lg` and `xl` up, so the stagger runs along a row, never down the page. */
  columns: { sm: number; lg: number; xl: number };
  /** Its place in a shared `lg` row (0 or 1), so the second half-width tile lands a beat after the first. */
  tileLg?: number;
}

const LAYOUT: Record<EvidenceCapabilityGroup['id'], GroupLayout> = {
  cursor: {
    icon: Move,
    tile: 'lg:col-span-2',
    grid: 'sm:grid-cols-2 lg:grid-cols-3',
    columns: { sm: 2, lg: 3, xl: 3 },
  },
  sound: { icon: Volume2, tile: '', grid: 'sm:grid-cols-2 lg:grid-cols-1', columns: { sm: 2, lg: 1, xl: 1 } },
  privacy: {
    icon: ShieldCheck,
    tile: '',
    grid: 'sm:grid-cols-2 lg:grid-cols-1',
    columns: { sm: 2, lg: 1, xl: 1 },
    tileLg: 1,
  },
  brand: {
    icon: Palette,
    tile: 'lg:col-span-2',
    grid: 'sm:grid-cols-2 xl:grid-cols-4',
    columns: { sm: 2, lg: 2, xl: 4 },
  },
};

/** The tile lands first; its items follow two steps (100 ms) later, a step apart along each row. */
const ITEM_STEP =
  '[--reveal-step:2] sm:[--reveal-step:calc(2+var(--col-sm))] lg:[--reveal-step:calc(2+var(--col-lg))] xl:[--reveal-step:calc(2+var(--col-xl))]';

/** The sound and the privacy tiles share a row from `lg` up: the second lands a beat after the first. */
const TILE_STEP = '[--reveal-step:0] lg:[--reveal-step:var(--tile-lg)]';

/**
 * What the clip adds around the capture (cursor, sound, privacy, brand), as a bento of four tiles on the raised
 * surface: the cursor and the brand span the row, the sound and the privacy share one. Each tile opens on its icon
 * and its name, then lists its items, a short title, one sentence and, where the reader will want to type it, the
 * config key as a lavender chip, pinned to the foot of its cell so the keys of a row line up. Nothing is ruled: the
 * tiles and the space between items do the grouping. Each tile rises once as it scrolls into view, then its items
 * a beat later, staggered along each row (Reveal); at rest, in the prerender and under reduced motion it is all
 * finished.
 */
export const EvidenceCapabilities = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.capabilities.groups' });

  return (
    <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
      {EVIDENCE_CAPABILITIES.map(({ id, items }) => {
        const { icon: Icon, tile, grid, columns, tileLg = 0 } = LAYOUT[id];

        return (
          <Reveal key={id} className={cn(TILE_STEP, tile)} style={{ '--tile-lg': tileLg } as CSSProperties}>
            <section
              aria-labelledby={`evidence-capabilities-${id}`}
              className="h-full rounded-3xl bg-surface-2 p-6 shadow-sm shadow-brand-900/5 ring-1 ring-foreground/[0.06] sm:p-8 lg:p-10 dark:ring-foreground/[0.08]"
            >
              <header className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-500/10 text-brand-700 ring-1 ring-inset ring-brand-500/15 dark:bg-brand-400/10 dark:text-brand-300 dark:ring-brand-300/15 [&_svg]:size-5">
                  <Icon aria-hidden="true" />
                </span>
                <h3
                  id={`evidence-capabilities-${id}`}
                  className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em] text-balance"
                >
                  {t(`${id}.title`)}
                </h3>
              </header>
              <ul className={cn('mt-8 grid gap-x-10 gap-y-8 sm:mt-10', grid)}>
                {items.map(({ id: itemId, code }, index) => (
                  <li key={itemId} className="min-w-0">
                    <Reveal
                      className={cn('flex h-full flex-col', ITEM_STEP)}
                      style={
                        {
                          '--col-sm': index % columns.sm,
                          '--col-lg': index % columns.lg,
                          '--col-xl': index % columns.xl,
                        } as CSSProperties
                      }
                    >
                      <h4 className="text-base font-semibold leading-snug text-foreground text-balance">
                        {t(`${id}.items.${itemId}.title`)}
                      </h4>
                      <p className="mt-1.5 max-w-prose text-base leading-relaxed text-muted-foreground text-pretty">
                        {t(`${id}.items.${itemId}.body`)}
                      </p>
                      {code && (
                        <span className="mt-auto flex pt-3.5">
                          <code className="max-w-full overflow-x-auto whitespace-nowrap rounded-md bg-brand-500/[0.08] px-2 py-0.5 font-mono text-[0.8125rem] leading-6 text-brand-700 ring-1 ring-inset ring-brand-500/15 dark:bg-brand-400/10 dark:text-brand-200 dark:ring-brand-300/20">
                            {code}
                          </code>
                        </span>
                      )}
                    </Reveal>
                  </li>
                ))}
              </ul>
            </section>
          </Reveal>
        );
      })}
    </div>
  );
};
