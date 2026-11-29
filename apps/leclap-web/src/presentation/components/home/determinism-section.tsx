import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { ArrowRight, Check, FileCode } from '@/presentation/components/icons';
import { CodeLines, PanelBar } from './code-block';
import {
  DETERMINISM_RUNS,
  firstRunWithSameInputs,
  slotOfLine,
  type DeterminismRun,
  type FieldName,
} from './determinism-runs.logic';
import { PillarSection } from './pillar-section';
import { Settle } from './settle';
import './determinism-runs.css';

const ITEMS = ['review', 'test', 'free'] as const;

// examples/motion-design/your-clip.json, trimmed to what makes the slots visible: the three declared fields (their
// labels, defaults and descriptions left out) and the three places the section fills them. The runs beside it are
// real renders of that file (determinism-runs.logic.ts records the commands and the digests).
const EXCERPT = `{
  "global": {
    "fields": {
      "clip": { "type": "media" },
      "title": { "type": "text", "maxLength": 28 },
      "accent": { "type": "color" }
    }
  },
  "sections": [{
    "type": "video",
    "options": { "videoUrl": "{{ clip }}" },
    "lowerThird": {
      "title": { "en": "{{ title }}" },
      "accent": "{{ accent }}"
    }
  }]
}`;

const LINES = EXCERPT.split('\n');

// One hue per field, shared by its lines in the excerpt and its dot beside each run's value, so a slot and what
// filled it read as one thing: the brand's three light tints, which hold on the player ink in both themes.
const SLOT_LINE: Record<FieldName, string> = {
  clip: 'bg-brand-400/[0.14]',
  title: 'bg-secondary-400/[0.14]',
  accent: 'bg-accent-400/[0.12]',
};
const SLOT_DOT: Record<FieldName, string> = {
  clip: 'bg-brand-400',
  title: 'bg-secondary-400',
  accent: 'bg-accent-400',
};

const slotLineProps = (index: number) => {
  const slot = slotOfLine(LINES[index] ?? '');

  return slot ? { className: SLOT_LINE[slot] } : undefined;
};

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Whether another run came out with this fingerprint too. */
const isShared = (run: DeterminismRun) => DETERMINISM_RUNS.filter(({ digest }) => digest === run.digest).length > 1;

/** A field's name, as the template spells it, behind its hue. */
const SlotName = ({ name }: { name: FieldName }) => (
  <dt className="inline-flex items-center gap-2 font-mono text-xs text-muted-foreground">
    <span aria-hidden="true" className={cn('size-2 rounded-full', SLOT_DOT[name])} />
    {name}
  </dt>
);

/**
 * What one run passed in: the clip (its own frame, before the template touched it), the line of text and the
 * accent. The swatch is painted with the value itself: it is the input on show, not a colour of the page.
 */
const RunInputs = ({ run }: { run: DeterminismRun }) => {
  const { clip, title, accent } = run.inputs;

  return (
    <dl className="det-inputs grid grid-cols-[4.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 text-sm">
      <SlotName name="clip" />
      <dd className="flex min-w-0 items-center gap-2">
        <img
          src={run.thumb}
          alt=""
          width={192}
          height={108}
          loading="lazy"
          decoding="async"
          className="aspect-video w-12 shrink-0 rounded-[0.3rem] object-cover ring-1 ring-foreground/10"
        />
        <span className="truncate font-mono text-xs text-foreground">{fileName(clip)}</span>
      </dd>
      <SlotName name="title" />
      <dd className="truncate font-medium text-foreground">{title}</dd>
      <SlotName name="accent" />
      <dd className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="size-4 shrink-0 rounded-[0.3rem] ring-1 ring-foreground/15"
          style={{ backgroundColor: accent }}
        />
        <span className="font-mono text-xs text-foreground">{accent}</span>
      </dd>
    </dl>
  );
};

/** A digest drawn one character per cell, so it can lock in from left to right. */
const DigestCells = ({ digest, className }: { digest: string; className?: string }) => (
  <span aria-hidden="true" className={cn('flex justify-end text-sm', className)}>
    {digest.split('').map((char, index) => (
      <span key={index} className="det-char tabular-nums" style={{ '--i': index } as CSSProperties}>
        {char}
      </span>
    ))}
  </span>
);

/**
 * The fingerprint, read whole by assistive tech. A rerun's caption first shows the run it repeats, still and dim,
 * so its own fingerprint locks in right under it, character under character.
 */
const Fingerprint = ({
  label,
  digest,
  shared,
  reference,
}: {
  label: string;
  digest: string;
  shared: boolean;
  reference?: { label: string; digest: string };
}) => (
  <figcaption className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5 px-3 py-2.5 font-mono text-xs text-player-fg/60">
    {reference && (
      <>
        <span aria-hidden="true">{reference.label}</span>
        <DigestCells digest={reference.digest} className="det-reference" />
      </>
    )}
    <span>
      {label}
      <span className="sr-only">{`: ${digest}`}</span>
    </span>
    <DigestCells digest={digest} className={cn('det-print text-player-fg', shared && 'det-shared')} />
  </figcaption>
);

/** One render: inputs in, the video's frame and its fingerprint out. The rerun says what it matches. */
const Run = ({ run }: { run: DeterminismRun }) => {
  const { t } = useTranslation('home');
  const first = firstRunWithSameInputs(run);
  const name = first ? t('determinism.proof.again', { n: first.run }) : t('determinism.proof.run', { n: run.run });

  return (
    <li
      className={cn(
        'det-run grid gap-3 rounded-2xl bg-foreground/[0.03] p-3 ring-1 ring-foreground/10 sm:p-4',
        first && 'ring-2 ring-[var(--color-success)]'
      )}
    >
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{name}</p>
        {first && (
          <p className="det-badge inline-flex items-center gap-1.5 rounded-full bg-[var(--color-success)] px-3 py-1 text-xs font-semibold text-player-ink [&_svg]:size-3.5">
            <Check aria-hidden="true" />
            {t('determinism.proof.same')}
          </p>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,17rem)_auto_minmax(0,1fr)] sm:items-center sm:gap-5">
        <RunInputs run={run} />
        <ArrowRight aria-hidden="true" className="hidden size-4 text-muted-foreground sm:block" />
        <figure
          className={cn(
            'min-w-0 overflow-clip rounded-xl bg-player-ink ring-1 ring-foreground/10',
            first && 'det-again'
          )}
        >
          <img
            src={run.poster}
            alt={t('determinism.proof.alt', { n: run.run, title: run.inputs.title })}
            width={640}
            height={360}
            loading="lazy"
            decoding="async"
            className="det-poster aspect-video w-full object-cover"
          />
          <Fingerprint
            label={first ? t('determinism.proof.matches', { n: first.run }) : t('determinism.proof.fingerprint')}
            digest={run.digest}
            shared={isShared(run)}
            reference={first && { label: t('determinism.proof.run', { n: first.run }), digest: first.digest }}
          />
        </figure>
      </div>
    </li>
  );
};

const LICENCE = 'CC BY 3.0';

/** The footage's attribution, which its licence asks for, with the licence linked. */
const Credit = () => {
  const { t } = useTranslation('home');
  const [before, after] = t('determinism.proof.credit').split(LICENCE);

  return (
    <p className="px-1 text-xs leading-relaxed text-muted-foreground text-pretty">
      {before}
      <a
        href="https://creativecommons.org/licenses/by/3.0/"
        rel="license noopener"
        target="_blank"
        className="underline underline-offset-4 hover:text-foreground"
      >
        {LICENCE}
      </a>
      {after}
    </p>
  );
};

/** The template as a screen: its typed inputs tinted, each in the hue of the values the runs pass to it. */
const TemplateCard = () => {
  const { t } = useTranslation('home');
  const [before, after] = t('determinism.proof.templateNote').split('--set');

  return (
    <div className="grid gap-4 lg:sticky lg:top-24">
      <figure className="min-w-0 overflow-hidden rounded-2xl bg-player-ink shadow-xl shadow-brand-900/15 ring-1 ring-foreground/10">
        <figcaption>
          <PanelBar icon={<FileCode aria-hidden="true" />} label="your-clip.json" />
        </figcaption>
        <CodeLines
          code={EXCERPT}
          language="json"
          ariaLabel={t('determinism.proof.templateLabel')}
          numbered
          lineProps={slotLineProps}
          className="py-4"
        />
      </figure>
      <p className="px-1 text-sm leading-relaxed text-muted-foreground text-pretty">
        {before}
        <code className="font-mono whitespace-nowrap text-foreground">--set</code>
        {after}
      </p>
    </div>
  );
};

/**
 * Deterministic, shown with inputs: one template declares three typed fields (a clip, a line of text, a colour),
 * and two different clips (with their own line and colour) give two different videos, each with its own
 * fingerprint. Then run 2's values go in again and come out with run 2's fingerprint: deterministic means repeatable, not fixed. On a wide
 * screen the template holds still beside the runs as they scroll past. Each run feeds in, its frame develops and
 * its fingerprint locks in as it rises (determinism-runs.css); the rerun's badge lands last and run 2's fingerprint
 * answers it. Then three reasons it matters, in words, and the two CLI commands as a footnote for the engineers.
 */
export const DeterminismSection = () => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="deterministic"
      eyebrow={t('determinism.eyebrow')}
      title={t('determinism.title')}
      subtitle={t('determinism.subtitle')}
      intro={
        <div className="grid gap-14">
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:gap-12">
            <TemplateCard />
            <div className="grid gap-4">
              <ol aria-label={t('determinism.proof.runsLabel')} className="det-runs grid gap-4 sm:gap-5">
                {DETERMINISM_RUNS.map((run) => (
                  <Run key={run.run} run={run} />
                ))}
              </ol>
              <Credit />
            </div>
          </div>

          <ul className="grid gap-8 sm:grid-cols-3 sm:gap-10">
            {ITEMS.map((id, index) => (
              <li key={id}>
                <Settle step={index} className="border-t border-divider pt-6">
                  <h3 className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em]">
                    {t(`determinism.items.${id}.title`)}
                  </h3>
                  <p className="mt-2 leading-relaxed text-gray-400 text-pretty">{t(`determinism.items.${id}.body`)}</p>
                </Settle>
              </li>
            ))}
          </ul>

          <dl
            aria-label={t('determinism.commandsLabel')}
            className="mx-auto grid max-w-3xl gap-1.5 text-center text-sm leading-relaxed text-muted-foreground"
          >
            <div>
              <dt className="inline font-mono text-foreground">leclap render --set … --manifest</dt>{' '}
              <dd className="inline">{t('determinism.footnote.record')}</dd>
            </div>
            <div>
              <dt className="inline font-mono text-foreground">leclap verify --rerender</dt>{' '}
              <dd className="inline">{t('determinism.footnote.check')}</dd>
            </div>
            <div>
              <dd className="inline">
                {t('determinism.footnote.platform')}{' '}
                <a
                  href="/doc/engine"
                  className="text-brand-700 underline underline-offset-4 hover:text-foreground dark:text-brand-300"
                >
                  {t('determinism.footnote.link')}
                </a>
              </dd>
            </div>
          </dl>
        </div>
      }
    />
  );
};
