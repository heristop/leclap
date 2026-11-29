import { useRef, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { ArrowRight, Braces, Check } from '@/presentation/components/icons';
import { CodeLines, PanelBar, type LineProps } from './code-block';
import {
  CONCEPT_STAGES,
  blockWindow,
  lineWindow,
  stageWindow,
  type ConceptBlockId,
  type ConceptStageId,
  type StageWindow,
} from './concept-scroll.logic';
import { useConceptScrub } from './use-concept-scrub';
import './concept-scroll.css';

// The concept in one gesture: examples/motion-design/formats.json is written, compiled into a timeline,
// rendered, fanned out into its three formats and verified, scrubbed by the scroll both ways. At rest (the
// prerendered HTML, no JavaScript, reduced motion) every piece stands in its final place, so the page reads
// as one finished diagram: template → timeline → three renders → the same digests twice.
//
// The excerpt is that sample's real JSON, trimmed to the keys the timeline shows: its first section in full
// and the names of the other three. The renders and digests come from rendering it with the CLI
// (`leclap render formats.json --formats all --manifest`), then rendering each format again: the second pass
// gave the same bytes. Frames at 1.6 s, from public/images/concept/.
const EXCERPT = `{
  "global": { "transition": { "type": "cut" } },
  "sections": [
    {
      "name": "hook",
      "camera": { "preset": "push-in" },
      "graphics": [{ "type": "flash", "at": 0.6 }],
      "kinetic": [{
        "text": { "en": "One story." },
        "preset": "cascade",
        "size": { "$format": {
          "landscape": 120,
          "portrait": 150,
          "square": 130
        } }
      }]
    },
    { "name": "proof" },
    { "name": "stat" },
    { "name": "outro" }
  ]
}`;

const LINES = EXCERPT.split('\n');

type FormatId = 'landscape' | 'portrait' | 'square';

const FORMATS: readonly {
  id: FormatId;
  ratio: string;
  size: string;
  digest: string;
  /** The poster's pixels, so the frame never shifts as it loads. */
  poster: { width: number; height: number };
}[] = [
  { id: 'landscape', ratio: '16:9', size: '1280×720', digest: '20063d6c07d1', poster: { width: 960, height: 540 } },
  { id: 'portrait', ratio: '9:16', size: '720×1280', digest: 'dec028d452af', poster: { width: 540, height: 960 } },
  { id: 'square', ratio: '1:1', size: '1080×1080', digest: '8e4de2f31bd9', poster: { width: 720, height: 720 } },
];

/** The excerpt line that sizes the title for each format. */
const formatOfLine = (line: string): FormatId | undefined =>
  FORMATS.find(({ id }) => line.trimStart().startsWith(`"${id}":`))?.id;

// The sample's landscape timeline, from its section durations (2.4 + 4 + 2.4 + 3.6 = 12.4 s, the length of
// the render). Preset and section names are identifiers, never translated.
const LENGTH = 12.4;
const SECTIONS = [
  { name: 'hook', at: 0, duration: 2.4 },
  { name: 'proof', at: 2.4, duration: 4 },
  { name: 'stat', at: 6.4, duration: 2.4 },
  { name: 'outro', at: 8.8, duration: 3.6 },
] as const;
const LANES: readonly { key: string; chips: readonly { at: number; label: string }[] }[] = [
  {
    key: 'kinetic',
    chips: [
      { at: 0, label: 'cascade' },
      { at: 2.4, label: 'rise' },
      { at: 6.4, label: 'counter' },
      { at: 8.8, label: 'split' },
    ],
  },
  {
    key: 'camera',
    chips: [
      { at: 0, label: 'push-in' },
      { at: 2.4, label: 'drift-left' },
      { at: 8.8, label: 'push-in' },
    ],
  },
  {
    key: 'graphics',
    chips: [
      { at: 0.6, label: 'flash' },
      { at: 2.9, label: 'underline' },
    ],
  },
];
const CUTS = [2.4, 6.4, 8.8];

const pct = (seconds: number) => `${(seconds / LENGTH) * 100}%`;

/** The custom properties that hand an element its scroll window(s). */
const win = (first: StageWindow, second?: StageWindow): CSSProperties =>
  ({
    '--a': first.from,
    '--b': first.to,
    ...(second && { '--a2': second.from, '--b2': second.to }),
  }) as CSSProperties;

/** A sub-window: the `start..end` share of a stage. */
const part = (id: ConceptStageId, start: number, end: number): StageWindow => {
  const { from, to } = stageWindow(id);

  return { from: from + (to - from) * start, to: from + (to - from) * end };
};

const blockStyle = (id: ConceptBlockId): CSSProperties => {
  const { from, to } = blockWindow(id);

  return { '--block-from': from, '--block-to': to } as CSSProperties;
};

/** One numbered step: it brightens as its stage begins. */
const Step = ({ stage }: { stage: ConceptStageId }) => {
  const { t } = useTranslation('home');
  const number = CONCEPT_STAGES.findIndex(({ id }) => id === stage) + 1;

  return (
    <div className="cx cx-step flex gap-3" style={win(part(stage, 0, 0.35))}>
      <span
        aria-hidden="true"
        className="relative isolate mt-0.5 grid size-6 shrink-0 place-items-center overflow-hidden rounded-full font-mono text-[0.625rem] font-semibold tabular-nums text-player-fg ring-1 ring-player-fg/25"
      >
        <span className="cx-step-mark brand-gradient absolute inset-0 -z-10" />
        {String(number).padStart(2, '0')}
      </span>
      <div className="min-w-0">
        <h3 className="font-display text-[0.9375rem] font-bold uppercase leading-6 tracking-[0.06em] text-player-fg">
          {t(`concept.steps.${stage}.title`)}
        </h3>
        <p className="text-[0.8125rem] leading-snug text-player-fg/65 text-pretty">
          {t(`concept.steps.${stage}.body`)}
        </p>
      </div>
    </div>
  );
};

const Panel = ({ block, className, children }: { block: ConceptBlockId; className?: string; children: ReactNode }) => (
  <div
    data-cx-block={block}
    style={blockStyle(block)}
    className={cn('flex min-w-0 flex-col p-4 sm:p-5 lg:p-4 xl:px-5', className)}
  >
    {children}
  </div>
);

const Excerpt = () => {
  const { t } = useTranslation('home');
  const fan = stageWindow('fan');

  return (
    <div className="mt-3 flex-1 overflow-hidden rounded-xl bg-player-fg/[0.03] ring-1 ring-player-fg/10">
      <PanelBar icon={<Braces />} label="formats.json" detail={t('concept.excerpt')} />
      <CodeLines
        code={EXCERPT}
        language="json"
        ariaLabel={t('concept.codeAria')}
        numbered
        className="py-3 text-[0.75rem] leading-[1.6] sm:text-[0.75rem] lg:leading-[1.75]"
        lineProps={(index) => {
          const format = formatOfLine(LINES[index]);
          const write = lineWindow(index, LINES.length);

          if (!format) return { className: 'cx cx-line', style: win(write) };

          const at = FORMATS.findIndex(({ id }) => id === format);
          const lights = { from: fan.from + at * 0.05, to: fan.from + at * 0.05 + 0.08 };

          const props: LineProps = {
            className: 'cx cx-line cx-format concept-format-line',
            style: win(write, lights),
            'data-format': format,
          };

          return props;
        }}
      />
    </div>
  );
};

// Each bar and chip takes its turn across the compile stage, top lane first: the sections, the lanes' chips,
// then the cuts.
const FLIGHT_COUNT = SECTIONS.length + LANES.reduce((total, { chips }) => total + chips.length, 0) + CUTS.length;
const LANE_OFFSETS: readonly number[] = LANES.map(
  (_, lane) => SECTIONS.length + LANES.slice(0, lane).reduce((total, { chips }) => total + chips.length, 0)
);
const CUTS_OFFSET = FLIGHT_COUNT - CUTS.length;

const flight = (order: number): StageWindow => {
  const { from, to } = stageWindow('compile');
  const slot = (to - from) / (FLIGHT_COUNT + 3);

  return { from: from + order * slot, to: from + (order + 4) * slot };
};

const timelineSummary = SECTIONS.map(({ name, at, duration }) => `${name} ${at}–${at + duration} s`).join(', ');

const Timeline = () => {
  const { t } = useTranslation('home');

  return (
    <div
      role="img"
      aria-label={`${t('concept.timelineLabel')}: ${timelineSummary}`}
      className="mt-3 font-mono text-[0.625rem] text-player-fg/55 sm:text-[0.6875rem]"
    >
      <div className="grid grid-cols-[4.25rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 sm:grid-cols-[4.75rem_minmax(0,1fr)]">
        <span>sections</span>
        <div className="relative flex h-6 overflow-hidden rounded-md">
          {SECTIONS.map(({ name, duration }, index) => (
            <span
              key={name}
              className={cn(
                'cx cx-fly flex min-w-0 items-center px-1.5 text-brand-200',
                index > 0 && 'border-l-2 border-player-ink',
                index === 0 ? 'bg-brand-400/34' : 'bg-brand-400/16'
              )}
              style={{ flexGrow: duration, flexBasis: 0, ...win(flight(index)) }}
            >
              <span className="truncate">{name}</span>
            </span>
          ))}
        </div>
        {LANES.map(({ key, chips }, lane) => (
          <Lane key={key} label={key}>
            {chips.map(({ at, label }, chip) => (
              <span
                key={`${label}-${at}`}
                className="cx cx-fly absolute inset-y-0 my-auto h-4 rounded-sm bg-player-fg/[0.08] px-1 leading-4 whitespace-nowrap text-player-fg/80"
                style={{ left: pct(at), ...win(flight(LANE_OFFSETS[lane] + chip)) }}
              >
                {label}
              </span>
            ))}
          </Lane>
        ))}
        <Lane label="transition">
          {CUTS.map((at, cut) => (
            <span
              key={at}
              className="cx cx-fly absolute inset-y-0.5 flex items-center gap-1 border-l-2 border-secondary-300 pl-1 leading-4 text-secondary-300"
              style={{ left: pct(at), ...win(flight(CUTS_OFFSET + cut)) }}
            >
              cut
            </span>
          ))}
        </Lane>
        <span />
        <div className="relative overflow-hidden">
          <div className="flex justify-between tabular-nums">
            <span>0 s</span>
            <span>{LENGTH.toFixed(1)} s</span>
          </div>
        </div>
      </div>
    </div>
  );
};

const Lane = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <span>{label}</span>
    <div className="relative h-5 overflow-hidden rounded-md bg-player-fg/[0.04]">
      {children}
      {/* Rendering sweeps a playhead across every lane while the landscape frame resolves. */}
      <span className="cx cx-playhead concept-playhead" style={win(part('render', 0, 0.8), part('render', 0.8, 1))} />
    </div>
  </>
);

const Frames = () => {
  const { t } = useTranslation('home');
  const render = part('render', 0.1, 0.8);
  const fan = stageWindow('fan');

  return (
    <div role="group" aria-label={t('concept.framesLabel')} className="concept-frames-box mt-4 lg:px-1 lg:py-3">
      <div className="concept-frames">
        {FORMATS.map(({ id, ratio, poster }, index) => (
          <figure
            key={id}
            data-format={id}
            className={cn(
              'cx relative m-0 overflow-hidden rounded-lg bg-player-ink shadow-lg shadow-black/40 ring-2 ring-[var(--format-hue)]',
              `concept-frame--${id} cx-frame-${id}`,
              id === 'landscape' && 'z-10 aspect-video',
              id === 'portrait' && 'aspect-[9/16]',
              id === 'square' && 'aspect-square'
            )}
            style={
              id === 'landscape'
                ? win(render, part('fan', 0, 0.55))
                : win({ from: fan.from + 0.03 + (index - 1) * 0.05, to: fan.from + 0.13 + (index - 1) * 0.05 })
            }
          >
            <img
              src={`/images/concept/formats-${id}.webp`}
              alt={t(`concept.frames.${id}`)}
              width={poster.width}
              height={poster.height}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 size-full object-cover"
            />
            <figcaption className="absolute top-1.5 left-1.5 rounded-sm bg-player-ink/75 px-1.5 py-0.5 font-mono text-[0.625rem] leading-4 text-[var(--format-hue)] backdrop-blur-sm">
              {ratio}
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
};

const Digests = () => {
  const { t } = useTranslation('home');

  return (
    <div className="mt-3 font-mono text-[0.6875rem] sm:text-xs">
      <p className="cx cx-rise truncate text-player-fg/55" style={win(part('verify', 0, 0.3))}>
        <span aria-hidden="true" className="pr-2 text-player-fg/35">
          $
        </span>
        <span className="text-secondary-300">leclap</span> render formats.json{' '}
        <span className="text-brand-300">--formats</span> all <span className="text-brand-300">--manifest</span>
      </p>
      <table className="mt-2 w-full border-collapse text-left">
        <thead className="text-[0.625rem] uppercase tracking-[0.12em] text-player-fg/45">
          <tr>
            <th className="py-1 pr-2 font-medium">{t('concept.verify.format')}</th>
            <th className="py-1 pr-2 font-medium">{t('concept.verify.render')}</th>
            <th className="py-1 pr-2 font-medium">{t('concept.verify.rerender')}</th>
            <th className="w-6 py-1 font-medium">
              <span className="sr-only">{t('concept.verify.match')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {FORMATS.map(({ id, size, digest }, index) => {
            const row = part('verify', 0.15 + index * 0.2, 0.55 + index * 0.2);

            return (
              <tr
                key={id}
                data-format={id}
                className="cx cx-rise border-t border-player-fg/10 tabular-nums"
                style={win(row)}
              >
                <td className="py-1 pr-2">
                  <span className="mr-1.5 inline-block size-1.5 rounded-full bg-[var(--format-hue)] align-middle" />
                  <span className="text-player-fg/85">{id}</span>{' '}
                  <span className="hidden text-player-fg/40 sm:inline">{size}</span>
                </td>
                <td className="py-1 pr-2 text-player-fg/70">{digest}</td>
                <td className="py-1 pr-2 text-player-fg/70">{digest}</td>
                <td className="py-1">
                  <span
                    className="cx cx-check grid size-5 place-items-center rounded-full bg-success/20 text-success"
                    style={win({ from: row.to - 0.02, to: Math.min(1, row.to + 0.06) })}
                  >
                    <Check aria-hidden="true" className="size-3" />
                    <span className="sr-only">{t('concept.verify.match')}</span>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export const ConceptScroll = () => {
  const { t } = useTranslation('home');
  const rootRef = useRef<HTMLDivElement>(null);
  const driver = useConceptScrub(rootRef);

  return (
    <div
      ref={rootRef}
      className="concept"
      {...(driver && { 'data-scrub': driver })}
      role="group"
      aria-label={t('concept.aria')}
    >
      <div className="concept-track">
        <div className="concept-stage">
          <div className="concept-canvas relative isolate">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-6 -z-10 rounded-[2.5rem] bg-linear-to-tr from-brand-500/16 via-brand-400/6 to-secondary-400/14 blur-2xl"
            />
            <div className="grid overflow-hidden rounded-2xl bg-player-ink text-player-fg shadow-xl shadow-brand-900/15 ring-1 ring-foreground/10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <Panel block="write" className="lg:border-r lg:border-player-fg/10">
                <Step stage="write" />
                <Excerpt />
              </Panel>
              <div className="flex min-w-0 flex-col border-t border-player-fg/10 lg:border-t-0">
                <Panel block="compile">
                  <Step stage="compile" />
                  <Timeline />
                </Panel>
                <Panel block="frames" className="border-t border-player-fg/10">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Step stage="render" />
                    <Step stage="fan" />
                  </div>
                  <Frames />
                </Panel>
                <Panel block="verify" className="border-t border-player-fg/10">
                  <Step stage="verify" />
                  <Digests />
                </Panel>
              </div>
            </div>
          </div>
        </div>
      </div>
      <p className="mx-auto mt-5 max-w-2xl text-center text-sm leading-relaxed text-muted-foreground text-balance">
        {t('concept.caption')}{' '}
        <Link
          to="/showcase?sample=formats"
          className="inline-flex items-center gap-1 text-brand-700 underline underline-offset-4 hover:text-foreground dark:text-brand-300 [&_svg]:size-3.5"
        >
          {t('concept.sampleLink')}
          <ArrowRight aria-hidden="true" />
        </Link>
      </p>
    </div>
  );
};
