import { useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import { ArrowRight, Braces, Check, Pause, Play, Volume2, VolumeX } from '@/presentation/components/icons';
import { CodeLines, PanelBar, type LineProps } from './code-block';
import {
  CONCEPT_AUDIO as AUDIO,
  CONCEPT_CLIP as CLIP,
  CONCEPT_CUTS as CUTS,
  CONCEPT_EXCERPT as EXCERPT,
  CONCEPT_FORMATS as FORMATS,
  CONCEPT_LANES as LANES,
  CONCEPT_LENGTH as LENGTH,
  CONCEPT_SECTIONS as SECTIONS,
  type FormatId,
} from './concept-sample';
import {
  CONCEPT_STAGES,
  audioLineWindows,
  blockWindow,
  lineSections,
  lineWindow,
  sectionWindows,
  stageWindow,
  type ConceptBlockId,
  type ConceptStageId,
  type StageWindow,
} from './concept-scroll.logic';
import { PINNED_QUERY, STICKY_TOP, useConceptScrub } from './use-concept-scrub';
import { useSamplePlayback } from './use-sample-playback';
import { useSampleScrub, type ScrubMode } from './use-sample-scrub';
import './concept-scroll.css';

// The concept in one gesture: examples/motion-design/formats.json is written, compiled into a timeline, rendered
// (the real video, scrubbed by the scroll, the template's lines and the timeline's bar lighting up for the section
// on screen), fanned out into its three formats and verified, scrubbed by the scroll both ways. At rest (the
// prerendered HTML, no JavaScript, reduced motion) every piece stands in its final place, so the page reads as one
// finished diagram: template → timeline → three renders → the same digests twice. The sample's data and how the
// renders, the clip and the digests were made live in concept-sample.ts.

const LINES = EXCERPT.split('\n');
const LINE_SECTIONS = lineSections(
  LINES,
  SECTIONS.map(({ name }) => name)
);
/** Each section's place on the video, as the `--clip` cursor reads it. */
const SECTION_WINDOWS = sectionWindows(SECTIONS, LENGTH);
/** The stretch of the video each music line of the excerpt plays, as the `--clip` cursor reads it. */
const AUDIO_WINDOWS = audioLineWindows(LINES, { length: LENGTH, ...AUDIO });

/** The excerpt line that sizes the title for each format. */
const formatOfLine = (line: string): FormatId | undefined =>
  FORMATS.find(({ id }) => line.trimStart().startsWith(`"${id}":`))?.id;

const pct = (seconds: number) => `${(seconds / LENGTH) * 100}%`;

/** The custom properties that hand an element its scroll window(s). */
const win = (first: StageWindow, second?: StageWindow): CSSProperties =>
  ({
    '--a': first.from,
    '--b': first.to,
    ...(second && { '--a2': second.from, '--b2': second.to }),
  }) as CSSProperties;

/** The custom properties that light an element while its section of the video plays. */
const clipLight = ({ from, to }: StageWindow): CSSProperties => ({ '--s0': from, '--s1': to }) as CSSProperties;
const sectionLight = (section: number): CSSProperties => clipLight(SECTION_WINDOWS[section]);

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

/** One line of the excerpt: it lands while the template is written, lights with its section, a format line with its frame. */
const excerptLine = (index: number): LineProps => {
  const fan = stageWindow('fan');
  const write = lineWindow(index, LINES.length);
  const section = LINE_SECTIONS[index];
  const format = formatOfLine(LINES[index]);
  const music = AUDIO_WINDOWS[index];
  const lit = section === null ? {} : sectionLight(section);
  const lights = music ? clipLight(music) : lit;

  if (!format) {
    return {
      className: cn('cx cx-line', (section !== null || music) && 'concept-lit'),
      style: { ...win(write), ...lights },
    };
  }

  const at = FORMATS.findIndex(({ id }) => id === format);
  const landing = { from: fan.from + at * 0.04, to: fan.from + at * 0.04 + 0.06 };

  return {
    className: 'cx cx-line cx-format concept-format-line concept-lit',
    style: { ...win(write, landing), ...lit },
    'data-format': format,
  };
};

const Excerpt = () => {
  const { t } = useTranslation('home');

  return (
    <div className="mt-3 flex-1 overflow-hidden rounded-xl bg-player-fg/[0.03] ring-1 ring-player-fg/10">
      <PanelBar icon={<Braces />} label="formats.json" detail={t('concept.excerpt')} />
      <CodeLines
        code={EXCERPT}
        language="json"
        ariaLabel={t('concept.codeAria')}
        numbered
        className="py-3 text-[0.75rem] leading-[1.6] sm:text-[0.75rem] lg:leading-[1.5]"
        lineProps={excerptLine}
      />
    </div>
  );
};

// Each bar and chip takes its turn across the compile stage, top lane first: the sections, the lanes' chips,
// the cuts, then the music.
const FLIGHT_COUNT = SECTIONS.length + LANES.reduce((total, { chips }) => total + chips.length, 0) + CUTS.length + 1;
const LANE_OFFSETS: readonly number[] = LANES.map(
  (_, lane) => SECTIONS.length + LANES.slice(0, lane).reduce((total, { chips }) => total + chips.length, 0)
);
const CUTS_OFFSET = FLIGHT_COUNT - CUTS.length - 1;
const MUSIC_FLIGHT = FLIGHT_COUNT - 1;

const flight = (order: number): StageWindow => {
  const { from, to } = stageWindow('compile');
  const slot = (to - from) / (FLIGHT_COUNT + 3);

  return { from: from + order * slot, to: from + (order + 4) * slot };
};

const timelineSummary = [
  ...SECTIONS.map(({ name, at, duration }) => `${name} ${at}–${at + duration} s`),
  `music ${AUDIO.track}, fade in ${AUDIO.fadeIn} s, fade out ${AUDIO.fadeOut} s`,
].join(', ');

/** The video's position on a lane: a box the width of the lane, its line on the right edge, slid by `--clip`. */
const Playhead = () => <span aria-hidden="true" className="concept-playhead" />;

const Lane = ({ label, tall, children }: { label: string; tall?: boolean; children: ReactNode }) => (
  <>
    <span>{label}</span>
    <div className={cn('relative overflow-hidden rounded-md bg-player-fg/[0.04]', tall ? 'h-7' : 'h-5')}>
      {children}
      <Playhead />
    </div>
  </>
);

/**
 * The music bed as a level envelope over the whole timeline: silence to full over the fade-in, full until the
 * fade-out, back to silence at the last frame, the ramps as long (in seconds) as the template's automation says.
 * The fill is the mix level: the bed sits at `AUDIO.volume` of the track.
 */
const ENVELOPE = [
  [0, 0],
  [AUDIO.fadeIn, 1],
  [LENGTH - AUDIO.fadeOut, 1],
  [LENGTH, 0],
]
  .map(([at, level]) => `${at},${1 - level}`)
  .join(' ');

const MusicLane = () => (
  <Lane label="music" tall>
    <span className="cx cx-sweep absolute inset-0" style={win(flight(MUSIC_FLIGHT))}>
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${LENGTH} 1`}
        preserveAspectRatio="none"
        className="size-full overflow-visible text-brand-300"
      >
        <polygon points={`${ENVELOPE} ${LENGTH},1 0,1`} fill="currentColor" fillOpacity="0.2" />
        <polyline
          points={ENVELOPE}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        className="absolute top-1/2 -translate-y-1/2 truncate whitespace-nowrap leading-4 text-player-fg/80"
        style={{ left: `calc(${pct(AUDIO.fadeIn)} + 0.375rem)`, right: `calc(${pct(AUDIO.fadeOut)} + 0.375rem)` }}
      >
        {AUDIO.track} · {AUDIO.volume * 100}%
      </span>
    </span>
  </Lane>
);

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
                'cx cx-fly concept-lit concept-bar relative flex min-w-0 items-center px-1.5 text-brand-200',
                index > 0 && 'border-l-2 border-player-ink',
                'bg-brand-400/16'
              )}
              style={{ flexGrow: duration, flexBasis: 0, ...win(flight(index)), ...sectionLight(index) }}
            >
              <span className="relative truncate">{name}</span>
            </span>
          ))}
          <Playhead />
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
        <MusicLane />
        <span />
        <div className="flex justify-between tabular-nums">
          <span>0 s</span>
          <span>{LENGTH.toFixed(1)} s</span>
        </div>
      </div>
    </div>
  );
};

type Playback = ReturnType<typeof useSamplePlayback>;

/**
 * The landscape render. Scrubbed, the scroll is the control and the clip loads once the stage is near; with no
 * scroll driver (reduced motion, the prerendered page) it rests on its last frame behind a play button
 * and a sound button: the music bed stays muted until the visitor turns it on. Scrubbed, the clip is silent.
 */
const RenderVideo = ({ scrub, playback }: { scrub: ScrubMode | null; playback: Playback }) => {
  const { t } = useTranslation('home');
  const { videoRef, playing, sound, toggle, toggleSound, videoEvents } = playback;
  const video = (
    <video
      ref={videoRef}
      muted
      playsInline
      preload="none"
      poster={CLIP.still('landscape')}
      aria-label={t('concept.frames.landscape')}
      className="absolute inset-0 size-full object-cover"
      {...(!scrub && { onClick: toggle, ...videoEvents })}
    >
      <source src={CLIP.scrub} type="video/mp4" />
    </video>
  );

  if (scrub) return video;

  const BUTTON =
    'absolute bottom-1.5 z-10 grid size-11 place-items-center rounded-full bg-player-ink/70 text-player-fg ring-1 ring-player-fg/20 backdrop-blur-sm transition-[background-color,scale] duration-200 hover:bg-player-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 active:scale-95 [&_svg]:size-4';

  return (
    <>
      {video}
      <button
        type="button"
        onClick={toggleSound}
        aria-label={t('concept.sound')}
        aria-pressed={sound}
        className={cn(BUTTON, 'right-14')}
      >
        {sound ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
      </button>
      <button
        type="button"
        onClick={toggle}
        aria-label={t('concept.play')}
        aria-pressed={playing}
        className={cn(BUTTON, 'right-1.5')}
      >
        {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
      </button>
    </>
  );
};

const frameStyle = (id: FormatId, index: number): CSSProperties => {
  const fan = stageWindow('fan');

  if (id === 'landscape') return win(part('render', 0, 0.06), part('fan', 0, 0.5));

  return win({ from: fan.from + 0.02 + (index - 1) * 0.04, to: fan.from + 0.1 + (index - 1) * 0.04 });
};

const Frames = ({
  scrub,
  playback,
  screenRef,
}: {
  scrub: ScrubMode | null;
  playback: Playback;
  screenRef: RefObject<HTMLElement | null>;
}) => {
  const { t } = useTranslation('home');

  return (
    <div role="group" aria-label={t('concept.framesLabel')} className="concept-frames-box mt-4 lg:px-1 lg:py-3">
      <div className="concept-frames">
        {FORMATS.map(({ id, ratio, still }, index) => (
          <figure
            key={id}
            ref={id === 'landscape' ? screenRef : undefined}
            data-format={id}
            className={cn(
              'cx relative m-0 overflow-hidden rounded-lg bg-player-ink shadow-lg shadow-black/40 ring-2 ring-[var(--format-hue)]',
              `concept-frame--${id} cx-frame-${id}`,
              id === 'landscape' && 'z-10 aspect-video',
              id === 'portrait' && 'aspect-[9/16]',
              id === 'square' && 'aspect-square'
            )}
            style={frameStyle(id, index)}
          >
            {id === 'landscape' ? (
              <RenderVideo scrub={scrub} playback={playback} />
            ) : (
              <img
                src={CLIP.still(id)}
                alt={t(`concept.frames.${id}`)}
                width={still.width}
                height={still.height}
                loading="lazy"
                decoding="async"
                className="absolute inset-0 size-full object-cover"
              />
            )}
            <figcaption className="pointer-events-none absolute top-1.5 left-1.5 rounded-sm bg-player-ink/75 px-1.5 py-0.5 font-mono text-[0.625rem] leading-4 text-[var(--format-hue)] backdrop-blur-sm">
              {ratio}
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
};

/** When a format's digest is first known (its render lands in the fan-out) and when the re-render confirms it. */
const digestWindows = (index: number) => {
  const fan = stageWindow('fan').from;

  return {
    render: { from: fan + 0.02 + index * 0.04, to: fan + 0.08 + index * 0.04 },
    rerender: part('verify', 0.15 + index * 0.2, 0.5 + index * 0.2),
  };
};

const CELL = 'border-t border-player-fg/10 py-1 pr-2';

const DigestRow = ({ id, size, digest, index }: { id: FormatId; size: string; digest: string; index: number }) => {
  const { t } = useTranslation('home');
  const { render, rerender } = digestWindows(index);

  return (
    <tr data-format={id} className="tabular-nums">
      <td className={CELL}>
        <span className="mr-1.5 inline-block size-1.5 rounded-full bg-[var(--format-hue)] align-middle" />
        <span className="text-player-fg/85">{id}</span>{' '}
        <span className="hidden text-player-fg/40 sm:inline">{size}</span>
      </td>
      <td className={cn(CELL, 'text-player-fg/70')}>
        <span className="cx cx-digest inline-block" style={win(render)}>
          {digest}
        </span>
      </td>
      <td className={cn(CELL, 'text-player-fg/70')}>
        <span className="cx cx-digest inline-block" style={win(rerender)}>
          {digest}
        </span>
      </td>
      <td className="border-t border-player-fg/10 py-1">
        <span
          className="cx cx-check grid size-5 place-items-center rounded-full bg-success/20 text-success"
          style={win({ from: rerender.to - 0.02, to: Math.min(1, rerender.to + 0.04) })}
        >
          <Check aria-hidden="true" className="size-3" />
          <span className="sr-only">{t('concept.verify.match')}</span>
        </span>
      </td>
    </tr>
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
      <table className="mt-2 w-full border-separate border-spacing-0 text-left">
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
          {FORMATS.map(({ id, size, digest }, index) => (
            <DigestRow key={id} id={id} size={size} digest={digest} index={index} />
          ))}
        </tbody>
      </table>
    </div>
  );
};

/**
 * What drives the render: the scroll wherever scroll-linked motion runs (with the pinned stage on desktop, as its
 * screen passes on phones), the visitor's play button otherwise.
 */
const useConceptRender = (rootRef: RefObject<HTMLDivElement | null>, driver: ReturnType<typeof useConceptScrub>) => {
  const pinned = useMediaQuery(PINNED_QUERY);
  const scrub: ScrubMode | null = driver && (pinned ? 'pinned' : 'pass');
  const playback = useSamplePlayback({ length: LENGTH, enabled: scrub === null, root: rootRef });
  const screenRef = useRef<HTMLElement>(null);

  useSampleScrub({
    mode: scrub,
    root: rootRef,
    screen: screenRef,
    video: playback.videoRef,
    length: LENGTH,
    fps: CLIP.fps,
    stickyTop: STICKY_TOP,
  });

  return { scrub, playback, screenRef };
};

const LINK =
  'inline-flex items-center gap-1 text-brand-700 underline underline-offset-4 hover:text-foreground dark:text-brand-300 [&_svg]:size-3.5';

export const ConceptScroll = () => {
  const { t } = useTranslation('home');
  const rootRef = useRef<HTMLDivElement>(null);
  const driver = useConceptScrub(rootRef);
  const { scrub, playback, screenRef } = useConceptRender(rootRef, driver);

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
                  <Frames scrub={scrub} playback={playback} screenRef={screenRef} />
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
      <div className="mx-auto mt-5 max-w-2xl text-center text-sm leading-relaxed text-muted-foreground">
        <p className="text-balance">{t('concept.caption')}</p>
        <Link to="/showcase?sample=formats" className={cn(LINK, 'mt-2')}>
          {t('concept.sampleLink')}
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
};
