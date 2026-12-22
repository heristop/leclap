import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { evidenceStepAnchor } from '@/config/evidence-structured-data';
import { ArrowRight } from '@/presentation/components/icons';
import { ShellCommand } from '@/presentation/components/home/code-block';
import { Reveal } from '@/presentation/components/home/reveal';
import { EVIDENCE_GUIDE_URL, EVIDENCE_START_STEPS } from './evidence-start';

const LINK =
  'group inline-flex min-h-11 items-center gap-1.5 rounded px-2 font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-4 transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:text-brand-300 dark:decoration-brand-300/30 [&_svg]:size-4';

/**
 * How to make an evidence video: the four steps of docs/evidence-video.md as numbered tiles on the raised surface
 * (the capabilities' bento), each ending on the command it runs, on the code screen the landing uses, so the
 * commands of a row line up at its foot. Two columns from `lg` up, the second a beat after the first; finished at
 * rest, in the prerender and under reduced motion (Reveal). Each step carries its own anchor, which the page's HowTo
 * JSON-LD links to. Then the full guide and the CLI reference.
 */
export const EvidenceStartSteps = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.start' });

  return (
    <>
      <ol className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        {EVIDENCE_START_STEPS.map(({ id, command }, index) => (
          <li key={id} id={evidenceStepAnchor(index + 1)} className="min-w-0 scroll-mt-24">
            <Reveal
              className="h-full [--reveal-step:0] lg:[--reveal-step:var(--column)]"
              style={{ '--column': index % 2 } as CSSProperties}
            >
              <article className="flex h-full flex-col rounded-3xl bg-surface-2 p-6 shadow-sm shadow-brand-900/5 ring-1 ring-foreground/[0.06] sm:p-8 dark:ring-foreground/[0.08]">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700 tabular-nums dark:text-brand-300">
                  {t('stepLabel', { n: index + 1 })}
                </p>
                <h3 className="mt-3 font-display text-xl font-bold uppercase leading-tight tracking-[0.02em] text-balance">
                  {t(`steps.${id}.title`)}
                </h3>
                <p className="mt-2 max-w-prose text-base leading-relaxed text-muted-foreground text-pretty">
                  {t(`steps.${id}.body`)}
                </p>
                <div className="mt-auto pt-6">
                  <pre className="overflow-x-auto rounded-xl bg-player-ink px-4 py-3 font-mono text-[0.8125rem] leading-6 text-player-fg ring-1 ring-inset ring-player-fg/10">
                    <code className="flex">
                      <ShellCommand command={command} />
                    </code>
                  </pre>
                </div>
              </article>
            </Reveal>
          </li>
        ))}
      </ol>
      <p className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <a href={EVIDENCE_GUIDE_URL} className={LINK}>
          {t('guide')}
          <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
        </a>
        <a href="/doc/cli" className={LINK}>
          {t('cli')}
          <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
        </a>
      </p>
    </>
  );
};
