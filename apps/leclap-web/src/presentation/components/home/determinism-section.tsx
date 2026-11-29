import { useRef, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { ArrowRight, Check, FileCode, Pencil } from '@/presentation/components/icons';
import { CodeLines, PanelBar } from './code-block';
import {
  DETERMINISM_RUNS,
  RUN_FPS,
  RUN_LENGTH,
  changeFrom,
  firstRunWithSameInputs,
  slotOfLine,
  type DeterminismRun,
  type FieldName,
} from './determinism-runs.logic';
import { PillarSection } from './pillar-section';
import { Settle } from './settle';
import { useScrollDriver } from './use-concept-scrub';
import { useSampleScrub } from './use-sample-scrub';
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

/** The field the last run changes: its lines in the excerpt light up once more as that run passes. */
const CHANGED_FIELD = DETERMINISM_RUNS.map(changeFrom).find(Boolean)?.field;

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

  return slot ? { className: cn(SLOT_LINE[slot], slot === CHANGED_FIELD && 'det-slot-changed') } : undefined;
};

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Whether another run came out with this fingerprint too. */
const isShared = (run: DeterminismRun) => DETERMINISM_RUNS.filter(({ digest }) => digest === run.digest).length > 1;

/** The lane's own scroll timeline, which every step of its pass through the template plays on. */
const laneStyle = (run: DeterminismRun) => ({ '--lane': `--det-lane-${run.lane}` }) as CSSProperties;

/**
 * One value a run passes in, behind the dot of its field's hue; the field's name is there for assistive tech. On
 * the run that changes one value, that value stands out in its hue with a "new" tag, and the rest step back.
 */
const Value = ({
  field,
  children,
  className,
  change,
}: {
  field: FieldName;
  children: ReactNode;
  className?: string;
  change?: { field: FieldName; was: string };
}) => {
  const { t } = useTranslation('home');
  const changed = change?.field === field;

  return (
    <div className="flex min-w-0 items-center gap-2">
      <dt className="shrink-0">
        <span aria-hidden="true" className={cn('block size-1.5 rounded-full', SLOT_DOT[field])} />
        <span className="sr-only">{field}</span>
      </dt>
      <dd
        className={cn(
          'flex min-w-0 items-center gap-1.5',
          className,
          change && !changed && 'text-muted-foreground',
          changed && 'det-changed'
        )}
      >
        <span
          className={cn(
            'min-w-0 truncate',
            changed && '-mx-1 rounded-md bg-secondary-400/20 px-1 ring-1 ring-secondary-500/50 ring-inset'
          )}
        >
          {children}
        </span>
        {changed && (
          <>
            <span className="sr-only">({t('determinism.proof.was', { value: change.was })})</span>
            <span
              aria-hidden="true"
              className="shrink-0 rounded-full bg-secondary-400 px-1.5 text-[0.625rem] leading-4 font-semibold uppercase tracking-[0.08em] text-player-ink"
            >
              {t('determinism.proof.newTag')}
            </span>
          </>
        )}
      </dd>
    </div>
  );
};

/**
 * What one run passes in: the clip (its own frame, before the template touched it), the speaker's name and role,
 * and the accent. The swatch is painted with the value itself: it is the input on show, not a colour of the page.
 * On a wide screen a wire runs from here into the template.
 */
const RunInputs = ({ run, label }: { run: DeterminismRun; label: string }) => {
  const { clip, name, role, accent } = run.inputs;
  const base = changeFrom(run);
  const change = base && { field: base.field, was: base.run.inputs[base.field] };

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
          <Value field="clip" change={change} className="font-mono text-xs text-foreground">
            {fileName(clip)}
          </Value>
          <Value field="name" change={change} className="font-medium text-foreground">
            {name}
          </Value>
          <Value field="role" change={change} className="text-muted-foreground">
            {role}
          </Value>
          <Value field="accent" change={change} className="font-mono text-xs text-foreground">
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-3 shrink-0 rounded-[0.2rem] ring-1 ring-foreground/15"
                style={{ backgroundColor: accent }}
              />
              {accent}
            </span>
          </Value>
        </dl>
      </div>
    </div>
  );
};

/** A digest drawn one character per cell, so it can lock in from left to right; read whole by assistive tech. */
const Digest = ({ digest, tone }: { digest: string; tone: 'plain' | 'shared' | 'new' }) => (
  <>
    <span className="sr-only">{digest}</span>
    <span
      aria-hidden="true"
      className={cn(
        'det-print flex font-mono text-sm tracking-[0.02em] text-foreground',
        tone === 'shared' && 'det-shared text-success-foreground dark:text-success',
        tone === 'new' && 'det-new text-secondary-700 dark:text-secondary-300'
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

const BADGE =
  'det-badge col-span-2 inline-flex items-center gap-1.5 justify-self-start rounded-full px-3 py-1 text-xs font-semibold text-player-ink [&_svg]:size-3.5';

/**
 * What comes out: the render itself, its fingerprint, and on the rerun and on the changed run the badge that says
 * what happened. The render is the video the CLI wrote, scrubbed frame by frame by the scroll as the lane passes,
 * both ways (use-sample-scrub.ts); without a scroll driver (the prerender, reduced motion) its last frame stands.
 */
const RunOutput = ({ run, scrubbing }: { run: DeterminismRun; scrubbing: boolean }) => {
  const { t } = useTranslation('home');
  const outputRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const first = firstRunWithSameInputs(run);
  const base = changeFrom(run);

  useSampleScrub({
    mode: scrubbing ? 'pass' : null,
    root: outputRef,
    screen: frameRef,
    video: videoRef,
    length: RUN_LENGTH,
    fps: RUN_FPS,
    stickyTop: 0,
  });

  const caption = () => {
    if (first) return t('determinism.proof.matches', { n: first.run });

    if (base) return t('determinism.proof.differs', { n: base.run.run });

    return t('determinism.proof.fingerprint');
  };
  const tone = () => {
    if (isShared(run)) return 'shared';

    if (base) return 'new';

    return 'plain';
  };

  return (
    <figure
      ref={outputRef}
      className="det-out grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 lg:relative lg:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] lg:rounded-xl lg:bg-foreground/[0.03] lg:p-2.5 lg:ring-1 lg:ring-foreground/10"
    >
      <div
        ref={frameRef}
        className="relative aspect-video overflow-clip rounded-lg bg-player-ink ring-1 ring-foreground/10"
      >
        <video
          ref={videoRef}
          muted
          playsInline
          disableRemotePlayback
          preload="none"
          poster={run.poster}
          aria-label={t('determinism.proof.alt', { n: run.run, name: run.inputs.name })}
          className="absolute inset-0 size-full object-cover"
        >
          <source src={run.video} type="video/mp4" />
        </video>
      </div>
      <figcaption className="grid min-w-0 gap-1">
        <span className="font-mono text-[0.6875rem] text-muted-foreground">{caption()}</span>
        <Digest digest={run.digest} tone={tone()} />
      </figcaption>
      {first && (
        <p className={cn(BADGE, 'bg-success')}>
          <Check aria-hidden="true" />
          {t('determinism.proof.same')}
        </p>
      )}
      {base && (
        <p className={cn(BADGE, 'bg-secondary-400')}>
          <Pencil aria-hidden="true" />
          {t('determinism.proof.newVideo')}
        </p>
      )}
    </figure>
  );
};

const laneLabel = (run: DeterminismRun, t: (key: string, options: { n: number }) => string) => {
  const first = firstRunWithSameInputs(run);

  if (first) return t('determinism.proof.again', { n: first.run });

  if (changeFrom(run)) return t('determinism.proof.changed', { n: run.run });

  return t('determinism.proof.run', { n: run.run });
};

/**
 * One run as a lane: its inputs, then what came out. On a phone the lane is a card of its own; on a wide screen
 * its two cells sit either side of the template on the pipeline's shared columns, wired into it.
 */
const Lane = ({ run, scrubbing }: { run: DeterminismRun; scrubbing: boolean }) => {
  const { t } = useTranslation('home');

  return (
    <li
      style={laneStyle(run)}
      className={cn(
        'det-lane grid gap-3 rounded-2xl bg-foreground/[0.03] p-3 ring-1 ring-foreground/10',
        'lg:col-span-3 lg:grid-cols-subgrid lg:items-center lg:rounded-none lg:bg-transparent lg:p-0 lg:ring-0',
        firstRunWithSameInputs(run) && 'ring-2 ring-success lg:ring-0',
        changeFrom(run) && 'ring-2 ring-secondary-400 lg:ring-0'
      )}
    >
      <RunInputs run={run} label={laneLabel(run, t)} />
      <div className="lg:col-start-3">
        <RunOutput run={run} scrubbing={scrubbing} />
      </div>
    </li>
  );
};

/** The template as a screen: its typed inputs tinted, each in the hue of the values the runs pass to it. */
const TemplateCard = () => {
  const { t } = useTranslation('home');
  const [before, after] = t('determinism.proof.templateNote').split('--set');

  return (
    <div className="grid content-start gap-3 lg:relative lg:z-10 lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:self-center">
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
const VERIFY = 'leclap verify';

/** The footage's credit, with its licence linked. Mixkit asks for none; the page gives it anyway. */
const Credit = () => {
  const { t } = useTranslation('home');
  const [before, after] = t('determinism.proof.credit').split(LICENCE);

  return (
    <p className="text-xs leading-relaxed text-muted-foreground text-pretty lg:text-right">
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

/** What the fingerprints buy a viewer, in one line: anyone can check a video, and where to read how. */
const CheckLine = () => {
  const { t } = useTranslation('home');
  const [before, after] = t('determinism.check').split(VERIFY);

  return (
    <p className="max-w-xl text-sm leading-relaxed text-muted-foreground text-pretty">
      {before}
      <code className="font-mono whitespace-nowrap text-foreground">{VERIFY}</code>
      {after}{' '}
      <a
        href="/doc/engine"
        className="group inline-flex items-center gap-1 font-medium whitespace-nowrap text-brand-700 underline decoration-brand-700/30 underline-offset-4 transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 dark:text-brand-300 dark:decoration-brand-300/30 [&_svg]:size-3.5"
      >
        {t('determinism.checkLink')}
        <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
      </a>
    </p>
  );
};

/**
 * Deterministic, shown as a pipeline: two face-cam clips, each with its own speaker, role and accent, go through
 * one template and come out as two different videos with their own fingerprints; run 2's values go in again and
 * come out with run 2's fingerprint, right under it; then run 2 with one new value (its title) comes out as a new
 * video with a fingerprint of its own. Deterministic means repeatable, not fixed. On a wide screen the inputs sit
 * left of the template and the videos right of it, one lane per run, so the matching fingerprints stand in one
 * column. As each lane rises its values feed in, a wire draws into the template, the slots they fill light up (on
 * the changed run, only the changed field's), a wire draws out, the render plays frame by frame with the scroll
 * and the fingerprint locks in; the rerun's badge lands and the shared fingerprint turns green, the changed run's
 * badge lands and its new fingerprint turns rose (determinism-runs.css). Then one line on what that lets anyone
 * do, and three reasons it matters.
 */
export const DeterminismSection = () => {
  const { t } = useTranslation('home');
  const scrubbing = useScrollDriver() !== null;

  return (
    <PillarSection
      id="deterministic"
      eyebrow={t('determinism.eyebrow')}
      title={t('determinism.title')}
      subtitle={t('determinism.subtitle')}
      intro={
        <div className="grid gap-14">
          <div className="det-pipeline grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)_23rem] lg:grid-rows-[repeat(4,auto)_auto] lg:gap-x-10 lg:gap-y-5">
            <TemplateCard />
            <ol
              aria-label={t('determinism.proof.runsLabel')}
              className="grid gap-4 lg:col-span-3 lg:col-start-1 lg:row-span-4 lg:row-start-1 lg:grid-cols-subgrid lg:grid-rows-subgrid lg:gap-y-5"
            >
              {DETERMINISM_RUNS.map((run) => (
                <Lane key={run.lane} run={run} scrubbing={scrubbing} />
              ))}
            </ol>
            <div className="grid gap-3 pt-2 lg:col-span-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-baseline lg:gap-10">
              <CheckLine />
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
        </div>
      }
    />
  );
};
