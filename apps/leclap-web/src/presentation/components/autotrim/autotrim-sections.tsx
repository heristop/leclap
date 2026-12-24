import { useTranslation } from 'react-i18next';
import { CodeBlock } from '@/presentation/components/home/code-block';
import { Settle } from '@/presentation/components/home/settle';
import {
  AUTOTRIM_GOALS,
  AUTOTRIM_LANGUAGES,
  AUTOTRIM_MODEL_MB,
  AUTOTRIM_NEEDS,
  AUTOTRIM_QUALITY,
  AUTOTRIM_STEPS,
  type AutotrimLanguage,
} from './autotrim-content';

/** The three passes, numbered because the order is the point. */
export const AutotrimSteps = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.how.steps' });

  return (
    <ol className="grid gap-10 lg:grid-cols-3 lg:gap-8">
      {AUTOTRIM_STEPS.map((id, index) => (
        <li key={id} className="min-w-0">
          <Settle step={index}>
            <div className="flex items-center gap-4">
              <span className="font-display text-5xl font-bold leading-none text-brand-700 tabular-nums dark:text-brand-300">
                {index + 1}
              </span>
              <span aria-hidden="true" className="h-px flex-1 bg-divider" />
            </div>
            <h3 className="mt-5 font-display text-2xl font-bold uppercase leading-tight tracking-[0.02em] text-balance">
              {t(`${id}.title`)}
            </h3>
            <p className="mt-3 max-w-prose text-base leading-relaxed text-muted-foreground text-pretty">
              {t(`${id}.body`)}
            </p>
          </Settle>
        </li>
      ))}
    </ol>
  );
};

/** The measured quality per model, each figure with a bar drawn to scale. */
export const AutotrimQuality = () => {
  const { t, i18n } = useTranslation('showcase', { keyPrefix: 'autotrimPage.quality' });
  const percent = new Intl.NumberFormat(i18n.resolvedLanguage, { style: 'percent' });
  const metrics = ['found', 'precise'] as const;

  return (
    <Settle className="mx-auto max-w-4xl">
      <div className="overflow-hidden rounded-3xl bg-surface-2 ring-1 ring-foreground/[0.06] dark:ring-foreground/[0.08]">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">{t('caption')}</caption>
          <thead>
            <tr className="border-b border-divider text-sm text-muted-foreground">
              <th scope="col" className="px-5 py-4 font-medium sm:px-8">
                {t('model')}
              </th>
              {metrics.map((metric) => (
                <th key={metric} scope="col" className="px-5 py-4 font-medium sm:px-8">
                  {t(metric)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {AUTOTRIM_QUALITY.map((row) => (
              <tr key={row.model} className="border-b border-divider last:border-b-0">
                <th scope="row" className="px-5 py-6 align-top sm:px-8">
                  <span className="font-mono text-base font-semibold">{row.model}</span>
                  <span className="mt-1 block text-sm font-normal text-muted-foreground">
                    {t(`models.${row.model}`)}
                  </span>
                </th>
                {metrics.map((metric) => (
                  <td key={metric} className="px-5 py-6 align-top sm:px-8">
                    <span className="font-display text-3xl font-bold tabular-nums sm:text-4xl">
                      {percent.format(row[metric])}
                    </span>
                    <span aria-hidden="true" className="mt-3 block h-1.5 overflow-hidden rounded-full bg-foreground/10">
                      <span
                        className="block h-full origin-left rounded-full bg-brand-500"
                        style={{ transform: `scaleX(${row[metric]})` }}
                      />
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mx-auto mt-6 max-w-2xl text-center text-base leading-relaxed text-muted-foreground text-pretty">
        {t('note')}
      </p>
    </Settle>
  );
};

/** The two jobs and the two together, each with the flags that ask for it. */
export const AutotrimGoals = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.use.goals' });

  return (
    <ul className="mx-auto mb-16 max-w-5xl border-b border-divider">
      {AUTOTRIM_GOALS.map(({ id, flags }) => (
        <li key={id} className="border-t border-divider">
          <Settle className="grid gap-x-8 gap-y-3 py-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div>
              <h3 className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em] text-balance">
                {t(`${id}.title`)}
              </h3>
              <p className="mt-1.5 max-w-prose text-base leading-relaxed text-muted-foreground text-pretty">
                {t(`${id}.body`)}
              </p>
            </div>
            <code className="w-fit font-mono text-sm font-medium text-brand-700 dark:text-brand-300 sm:text-base">
              {flags}
            </code>
          </Settle>
        </li>
      ))}
    </ul>
  );
};

const CLI = `npx @leclap/cli transcribe interview.mov --autotrim
npx @leclap/cli transcribe interview.mov --autotrim --fillers fr --out clean.mp4`;

const TEMPLATE = `{
  "options": {
    "trimSilence": {
      "edges": true,
      "gaps": {},
      "fillers": { "language": "fr" }
    }
  }
}`;

/** A sentence naming CLI flags: each flag in the code face, kept whole where a line would break after its dashes. */
const WithFlags = ({ text }: { text: string }) =>
  text.split(/(--[a-z]+(?:-[a-z]+)*)/).map((part, index) =>
    part.startsWith('--') ? (
      <code key={index} className="whitespace-nowrap font-mono text-[0.9em] text-foreground">
        {part}
      </code>
    ) : (
      part
    )
  );

/** The two ways in: the CLI for one video, or `trimSilence` on a template's footage section. */
export const AutotrimUse = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.use' });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Settle className="min-w-0">
        <CodeBlock label={t('cliLabel')} ariaLabel={t('cliLabel')} code={CLI} language="shell" />
        <p className="mt-4 max-w-prose text-base leading-relaxed text-muted-foreground text-pretty">
          <WithFlags text={t('cliBody')} />
        </p>
      </Settle>
      <Settle step={1} className="min-w-0">
        <CodeBlock label={t('templateLabel')} ariaLabel={t('templateLabel')} code={TEMPLATE} language="json" />
        <p className="mt-4 max-w-prose text-base leading-relaxed text-muted-foreground text-pretty">
          {t('templateBody')}
        </p>
      </Settle>
    </div>
  );
};

/** What has to be on the machine, job by job, and where it runs. */
export const AutotrimNeeds = () => {
  const { t, i18n } = useTranslation('showcase', { keyPrefix: 'autotrimPage.use.needs' });
  const size = new Intl.NumberFormat(i18n.resolvedLanguage, { style: 'unit', unit: 'megabyte' }).format(
    AUTOTRIM_MODEL_MB
  );

  return (
    <Settle className="mx-auto mt-16 max-w-4xl">
      <h3 className="text-center font-display text-2xl font-bold uppercase tracking-[0.02em] text-balance">
        {t('title')}
      </h3>
      <p className="mx-auto mt-3 max-w-2xl text-center text-base leading-relaxed text-muted-foreground text-balance">
        {t('body')}
      </p>
      <dl className="mt-8 border-b border-divider">
        {AUTOTRIM_NEEDS.map((id) => (
          <div
            key={id}
            className="grid gap-x-8 gap-y-1 border-t border-divider py-4 sm:grid-cols-[14rem_minmax(0,1fr)]"
          >
            <dt className="text-base font-semibold">{t(`${id}.title`)}</dt>
            <dd className="text-base leading-relaxed text-muted-foreground text-pretty">{t(`${id}.body`, { size })}</dd>
          </div>
        ))}
      </dl>
    </Settle>
  );
};

const ALWAYS_CUT =
  'rounded-md border border-transparent bg-secondary-500/10 px-2 py-0.5 text-sm text-secondary-700 dark:bg-secondary-400/15 dark:text-secondary-200';
const CUT_IN_CONTEXT =
  'rounded-md border border-dashed border-secondary-500/60 px-2 py-0.5 text-sm text-secondary-700 dark:border-secondary-400/60 dark:text-secondary-200';

/** One row per language, so the list stays readable however many the engine knows. */
export const AutotrimLanguages = ({ languages = AUTOTRIM_LANGUAGES }: { languages?: readonly AutotrimLanguage[] }) => {
  const { t, i18n } = useTranslation('showcase', { keyPrefix: 'autotrimPage.use' });
  const names = new Intl.DisplayNames([i18n.resolvedLanguage ?? 'en'], { type: 'language' });

  return (
    <Settle className="mt-16">
      <h3 className="text-center font-display text-2xl font-bold uppercase tracking-[0.02em] text-balance">
        {t('languagesTitle')}
      </h3>
      <ul className="mx-auto mt-8 grid max-w-4xl gap-x-12 md:grid-cols-2">
        {languages.map(({ code, always, inContext, measured }) => (
          <li key={code} className="flex items-baseline gap-4 border-t border-divider py-3">
            <p className="w-28 shrink-0 text-base">
              <span className="font-semibold capitalize">{names.of(code)}</span>
              {measured && <span className="block text-sm text-muted-foreground">{t('languagesMeasured')}</span>}
            </p>
            <p lang={code} className="flex min-w-0 flex-wrap gap-1.5">
              {always.map((word) => (
                <span key={word} className={ALWAYS_CUT}>
                  {word}
                </span>
              ))}
              {inContext.map((word) => (
                <span key={word} className={CUT_IN_CONTEXT}>
                  {word}
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
      {languages.some(({ inContext }) => inContext.length > 0) && (
        <p className="mt-6 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <span aria-hidden="true" className="h-4 w-6 shrink-0 rounded border border-dashed border-secondary-500/60" />
          {t('languagesInContext')}
        </p>
      )}
      <p className="mx-auto mt-8 max-w-2xl text-center text-base leading-relaxed text-muted-foreground text-pretty">
        {t('languagesNote')}
      </p>
    </Settle>
  );
};

/** What it will not do, said as plainly as what it does. */
export const AutotrimFinePrint = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.limits' });
  const items = ['optIn', 'language', 'local', 'hosts', 'length', 'check'] as const;

  return (
    <ul className="mx-auto grid max-w-4xl gap-x-10 gap-y-5 sm:grid-cols-2">
      {items.map((id, index) => (
        <li key={id}>
          <Settle step={index % 2} className="flex gap-3 text-base leading-relaxed">
            <span aria-hidden="true" className="mt-[0.8em] h-0.5 w-4 shrink-0 rounded-full bg-foreground/35" />
            <span>
              <span className="font-semibold text-foreground">{t(`${id}.title`)}</span>{' '}
              <span className="text-muted-foreground">{t(`${id}.body`)}</span>
            </span>
          </Settle>
        </li>
      ))}
    </ul>
  );
};
