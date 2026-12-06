import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '@/presentation/components/home/reveal';
import { EVIDENCE_CAPABILITIES } from './evidence-capabilities';

/** The group's items are laid out two to a row from `sm` up, so the beat that staggers them is the column. */
const COLUMNS = 2;

/**
 * What the clip adds around the capture (cursor, sound, privacy, brand), as a spec sheet: one hairline per group,
 * the group's name in a column of its own from `lg` up, and its items two to a row beside it, each a short title,
 * one sentence and, where the reader will want to type it, the config key. Nothing is boxed. Each block fades in
 * once as it scrolls into view, the two items of a row a beat apart (Reveal); at rest, in the prerender and under
 * reduced motion it is all finished.
 */
export const EvidenceCapabilities = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.capabilities.groups' });

  return (
    <div className="mx-auto max-w-5xl">
      {EVIDENCE_CAPABILITIES.map(({ id, items }) => (
        <section
          key={id}
          aria-labelledby={`evidence-capabilities-${id}`}
          className="grid gap-6 border-t border-border py-10 first:border-t-0 first:pt-0 lg:grid-cols-[13rem_1fr] lg:gap-10"
        >
          <Reveal>
            <h3
              id={`evidence-capabilities-${id}`}
              className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em] text-balance"
            >
              {t(`${id}.title`)}
            </h3>
          </Reveal>
          <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {items.map(({ id: itemId, code }, index) => (
              <li key={itemId}>
                <Reveal
                  className="[--reveal-step:0] sm:[--reveal-step:var(--column)]"
                  style={{ '--column': index % COLUMNS } as CSSProperties}
                >
                  <h4 className="text-base font-semibold leading-snug text-balance">
                    {t(`${id}.items.${itemId}.title`)}
                  </h4>
                  <p className="mt-2 text-base leading-relaxed text-muted-foreground text-pretty">
                    {t(`${id}.items.${itemId}.body`)}
                  </p>
                  {code && (
                    <code className="mt-3 block max-w-full overflow-x-auto font-mono text-[0.8125rem] leading-5 text-brand-700 dark:text-brand-300">
                      {code}
                    </code>
                  )}
                </Reveal>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
