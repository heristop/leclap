import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Check, FileCode } from '@/presentation/components/icons';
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

// examples/motion-design/your-clip.json, trimmed to what makes the slots visible: the four declared fields (their
// labels, defaults and descriptions left out) and the four places the section fills them. The runs beside it are
// real renders of that file (determinism-runs.logic.ts records the footage, the commands and the digests).
const EXCERPT = `{
  "global": {
    "fields": {
      "clip": { "type": "media" },
      "name": { "type": "text", "maxLength": 28 },
      "role": { "type": "text", "maxLength": 36 },
      "accent": { "type": "color" }
    }
  },
  "sections": [{
    "type": "video",
    "options": { "videoUrl": "{{ clip }}" },
    "lowerThird": {
      "title": { "en": "{{ name }}" },
      "subtitle": { "en": "{{ role }}" },
      "accent": "{{ accent }}"
    }
  }]
}`;

const LINES = EXCERPT.split('\n');

// One hue per kind of input, shared by a field's lines in the excerpt and its dot beside each run's value, so a
// slot and what filled it read as one thing: lavender for the clip, rose for the text, yellow for the colour. The
// brand's light tints hold on the player ink in both themes. `det-slot-*` hands the line its hue for the moment
// a run's values land in it (determinism-runs.css).
const SLOT_LINE: Record<FieldName, string> = {
  clip: 'det-slot det-slot-media bg-brand-400/[0.12]',
  name: 'det-slot det-slot-text bg-secondary-400/[0.12]',
  role: 'det-slot det-slot-text bg-secondary-400/[0.12]',
  accent: 'det-slot det-slot-color bg-accent-400/[0.1]',
};
const SLOT_DOT: Record<FieldName, string> = {
  clip: 'bg-brand-400',
  name: 'bg-secondary-400',
  role: 'bg-secondary-400',
  accent: 'bg-accent-400',
};

const slotLineProps = (index: number) => {
  const slot = slotOfLine(LINES[index] ?? '');

  return slot ? { className: SLOT_LINE[slot] } : undefined;
};

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Whether another run came out with this fingerprint too. */
const isShared = (run: DeterminismRun) => DETERMINISM_RUNS.filter(({ digest }) => digest === run.digest).length > 1;

/** The run's own scroll timeline, which every step of its pass through the template plays on. */
const laneStyle = (run: DeterminismRun) => ({ '--lane': `--det-lane-${run.run}` }) as CSSProperties;

/** One value a run passes in, behind the dot of its field's hue; the field's name is there for assistive tech. */
const Value = ({ field, children, className }: { field: FieldName; children: ReactNode; className?: string }) => (
  <div className="flex min-w-0 items-center gap-2">
    <dt className="shrink-0">
      <span aria-hidden="true" className={cn('block size-1.5 rounded-full', SLOT_DOT[field])} />
      <span className="sr-only">{field}</span>
    </dt>
    <dd className={cn('min-w-0 truncate', className)}>{children}</dd>
  </div>
);

/**
 * What one run passes in: the clip (its own frame, before the template touched it), the speaker's name and role,
 * and the accent. The swatch is painted with the value itself: it is the input on show, not a colour of the page.
 * On a wide screen a wire runs from here into the template.
 */
const RunInputs = ({ run, label }: { run: DeterminismRun; label: string }) => {
  const { clip, name, role, accent } = run.inputs;

  return (
    <div className="det-in grid gap-2.5 lg:relative lg:rounded-xl lg:bg-foreground/[0.03] lg:p-3 lg:ring-1 lg:ring-foreground/10">
      <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <div className="det-feed flex items-start gap-3">
        <img
          src={run.thumb}
          alt=""
          width={192}
          height={108}
          loading="lazy"
          decoding="async"
          className="mt-0.5 aspect-video w-16 shrink-0 rounded-md object-cover ring-1 ring-foreground/10"
        />
        <dl className="grid min-w-0 flex-1 gap-1 text-sm leading-snug">
          <Value field="clip" className="font-mono text-xs text-foreground">
            {fileName(clip)}
          </Value>
          <Value field="name" className="font-medium text-foreground">
            {name}
          </Value>
          <Value field="role" className="text-muted-foreground">
            {role}
          </Value>
          <Value field="accent" className="flex items-center gap-1.5 font-mono text-xs text-foreground">
            <span
              aria-hidden="true"
              className="size-3 shrink-0 rounded-[0.2rem] ring-1 ring-foreground/15"
              style={{ backgroundColor: accent }}
            />
            {accent}
          </Value>
        </dl>
      </div>
    </div>
  );
};

/** A digest drawn one character per cell, so it can lock in from left to right; read whole by assistive tech. */
const Digest = ({ digest, shared }: { digest: string; shared: boolean }) => (
  <>
    <span className="sr-only">{digest}</span>
    <span
      aria-hidden="true"
      className={cn(
        'det-print flex font-mono text-sm tracking-[0.02em] text-foreground',
        shared && 'det-shared text-success-foreground dark:text-success'
      )}
    >
      {digest.split('').map((char, index) => (
        <span key={index} className="det-char tabular-nums" style={{ '--i': index } as CSSProperties}>
          {char}
        </span>
      ))}
    </span>
  </>
);

/** What comes out: the video's frame, its fingerprint, and on the rerun the badge that says it matched. */
const RunOutput = ({ run }: { run: DeterminismRun }) => {
  const { t } = useTranslation('home');
  const first = firstRunWithSameInputs(run);

  return (
    <figure className="det-out grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 lg:relative lg:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] lg:rounded-xl lg:bg-foreground/[0.03] lg:p-2.5 lg:ring-1 lg:ring-foreground/10">
      <div className="overflow-clip rounded-lg bg-player-ink ring-1 ring-foreground/10">
        <img
          src={run.poster}
          alt={t('determinism.proof.alt', { n: run.run, name: run.inputs.name })}
          width={640}
          height={360}
          loading="lazy"
          decoding="async"
          className="det-poster aspect-video w-full object-cover"
        />
      </div>
      <figcaption className="grid min-w-0 gap-1">
        <span className="font-mono text-[0.6875rem] text-muted-foreground">
          {first ? t('determinism.proof.matches', { n: first.run }) : t('determinism.proof.fingerprint')}
        </span>
        <Digest digest={run.digest} shared={isShared(run)} />
      </figcaption>
      {first && (
        <p className="det-badge col-span-2 inline-flex items-center gap-1.5 justify-self-start rounded-full bg-success px-3 py-1 text-xs font-semibold text-player-ink [&_svg]:size-3.5">
          <Check aria-hidden="true" />
          {t('determinism.proof.same')}
        </p>
      )}
    </figure>
  );
};

/**
 * One run as a lane: its inputs, then what came out. On a phone the lane is a card of its own; on a wide screen
 * its two cells sit either side of the template on the pipeline's shared columns, wired into it.
 */
const Lane = ({ run }: { run: DeterminismRun }) => {
  const { t } = useTranslation('home');
  const first = firstRunWithSameInputs(run);
  const label = first ? t('determinism.proof.again', { n: first.run }) : t('determinism.proof.run', { n: run.run });

  return (
    <li
      style={laneStyle(run)}
      className={cn(
        'det-lane grid gap-3 rounded-2xl bg-foreground/[0.03] p-3 ring-1 ring-foreground/10',
        'lg:col-span-3 lg:grid-cols-subgrid lg:items-center lg:rounded-none lg:bg-transparent lg:p-0 lg:ring-0',
        first && 'ring-2 ring-success lg:ring-0'
      )}
    >
      <RunInputs run={run} label={label} />
      <div className="lg:col-start-3">
        <RunOutput run={run} />
      </div>
    </li>
  );
};

/** The template as a screen: its typed inputs tinted, each in the hue of the values the runs pass to it. */
const TemplateCard = () => {
  const { t } = useTranslation('home');
  const [before, after] = t('determinism.proof.templateNote').split('--set');

  return (
    <div className="grid content-start gap-3 lg:relative lg:z-10 lg:col-start-2 lg:row-span-3 lg:row-start-1">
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
          className="py-3"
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

const LICENCE = 'Mixkit Stock Video Free License';

/** The footage's credit, with its licence linked. Mixkit asks for none; the page gives it anyway. */
const Credit = () => {
  const { t } = useTranslation('home');
  const [before, after] = t('determinism.proof.credit').split(LICENCE);

  return (
    <p className="text-xs leading-relaxed text-muted-foreground text-pretty lg:col-span-3 lg:text-right">
      {before}
      <a
        href="https://mixkit.co/license/#videoFree"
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

/**
 * Deterministic, shown as a pipeline: two face-cam clips, each with its own speaker, role and accent, go through
 * one template and come out as two different videos with their own fingerprints; then run 2's values go in again
 * and come out with run 2's fingerprint, right under it. Deterministic means repeatable, not fixed. On a wide
 * screen the inputs sit left of the template and the videos right of it, one lane per run, so the two matching
 * fingerprints stand in one column. As each lane rises its values feed in, a wire draws into the template, the
 * slots they fill light up, a wire draws out, the frame develops and the fingerprint locks in; the rerun's badge
 * lands last and the shared fingerprint turns green (determinism-runs.css). Then three reasons it matters, in
 * words, and the two CLI commands as a footnote for the engineers.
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
          <div className="det-pipeline grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)_23rem] lg:grid-rows-[repeat(3,auto)_auto] lg:gap-x-10 lg:gap-y-5">
            <TemplateCard />
            <ol
              aria-label={t('determinism.proof.runsLabel')}
              className="grid gap-4 lg:col-span-3 lg:col-start-1 lg:row-span-3 lg:row-start-1 lg:grid-cols-subgrid lg:grid-rows-subgrid lg:gap-y-5"
            >
              {DETERMINISM_RUNS.map((run) => (
                <Lane key={run.run} run={run} />
              ))}
            </ol>
            <Credit />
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
