import { useRef, type CSSProperties, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/hooks/use-media-query';
import { FilmScreen } from '@/presentation/components/film-frame';
import { ArrowDown, ArrowRight, Braces, Film, Pause, Play } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';
import { ExcerptLines, PanelBar } from './code-block';
import { ConceptScroll } from './concept-scroll';
import type { ExcerptMark } from './code-tokens.logic';
import { PillarSection } from './pillar-section';
import {
  TYPE_IMPACT_LENGTH as LENGTH,
  TYPE_IMPACT_SCENES as SCENES,
  formatSeconds,
  revealSpan,
  revealTypes,
  revealWindow,
  type ScenePhase,
  type TypeImpactScene,
} from './type-impact-scenes.logic';
import { useCompositeJoin } from './use-composite-join';
import { PINNED_QUERY, useScrollDriver } from './use-concept-scrub';
import { useSamplePlayback } from './use-sample-playback';
import { useSampleScrub, type ScrubMode } from './use-sample-scrub';
import './composite-join.css';

/** The lines lit while a section's title arrives, then while it holds. */
const LIT: Record<ScenePhase, readonly ExcerptMark[]> = {
  reveal: ['reveal', 'text'],
  rest: ['text', 'section'],
};

const share = (seconds: number, of: number) => `${(seconds / of) * 100}%`;

/** The section's reveals inside it, as the timeline draws them: one bar from the first text to the last. */
const revealBar = (section: TypeImpactScene) => {
  const { from, to } = revealWindow(section);

  return { left: share(from, section.duration), width: share(to - from, section.duration) };
};

/** Colours of a timeline segment: lavender while its section plays, its reveal bar rose while the title arrives. */
const SEGMENT: Record<'off' | ScenePhase, { fill: string; bar: string }> = {
  off: { fill: 'bg-player-fg/[0.06] text-player-fg/55', bar: 'bg-secondary-400/20' },
  reveal: { fill: 'bg-brand-400/30 text-brand-200', bar: 'bg-secondary-300' },
  rest: { fill: 'bg-brand-400/22 text-brand-200', bar: 'bg-secondary-400/45' },
};

const TimelineSegment = ({
  section,
  first,
  on,
  phase,
}: {
  section: TypeImpactScene;
  first: boolean;
  on: boolean;
  phase: ScenePhase;
}) => {
  const { fill, bar } = SEGMENT[on ? phase : 'off'];

  return (
    <div
      className={cn(
        'relative flex min-w-0 items-center px-2 transition-colors duration-300',
        !first && 'border-l-2 border-player-ink',
        fill
      )}
      style={{ flexGrow: section.duration, flexBasis: 0 }}
    >
      <span
        className={cn('absolute bottom-0 h-1 rounded-full transition-colors duration-300', bar)}
        style={revealBar(section)}
      />
      <span className="relative truncate pl-1">{section.name}</span>
    </div>
  );
};

/**
 * Under the render, its three sections as a strip: the one playing in lavender with its title's reveal in rose,
 * the same pair the excerpt's lit lines take, and a playhead the frame loop moves through `--playhead`.
 */
const SampleTimeline = ({
  playheadRef,
  scene,
  phase,
}: {
  playheadRef: RefObject<HTMLDivElement | null>;
  scene: number;
  phase: ScenePhase;
}) => (
  <div aria-hidden="true" className="mt-4 font-mono text-[0.6875rem] text-player-fg/55">
    <div
      ref={playheadRef}
      className="relative flex h-8 overflow-hidden rounded-md"
      style={{ '--playhead': 0 } as CSSProperties}
    >
      {SCENES.map((section, index) => (
        <TimelineSegment key={section.name} section={section} first={index === 0} on={index === scene} phase={phase} />
      ))}
      <span className="absolute inset-y-0 left-[calc(var(--playhead)*100%)] w-0.5 -translate-x-1/2 rounded-full bg-player-fg shadow-[0_0_0_1px_var(--color-player-ink)]" />
    </div>
    <div className="mt-1.5 flex justify-between tabular-nums">
      <span>0 s</span>
      <span>{LENGTH.toFixed(1)} s</span>
    </div>
  </div>
);

/**
 * The excerpt's three marks read back as the render's own facts, for the section playing: its title, its reveal
 * and its window on the render's clock, each lit at the same moment as its lines. Identifiers and numbers from
 * the template only, so nothing here is translated. A value that changes crossfades like the excerpt's lines.
 */
const traceRows = (section: TypeImpactScene) => {
  const { from, to } = revealSpan(section);

  return [
    { mark: 'text' as const, key: section.titleKey, value: section.lines.map(({ text }) => `"${text}"`).join(' · ') },
    {
      mark: 'reveal' as const,
      key: 'reveal',
      value: `${revealTypes(section).join(' / ')} · ${formatSeconds(from)} s → ${formatSeconds(to)} s`,
    },
    {
      mark: 'section' as const,
      key: 'duration',
      value: `${formatSeconds(section.start)} s → ${formatSeconds(section.start + section.duration)} s`,
    },
  ];
};

const TRACES = SCENES.map(traceRows);

const SampleTrace = ({ scene, phase }: { scene: number; phase: ScenePhase }) => (
  <dl aria-hidden="true" className="mt-5 grid gap-1 font-mono text-xs">
    {TRACES[scene].map(({ mark, key }, row) => {
      const lit = LIT[phase].includes(mark);
      const rose = mark === 'reveal';

      return (
        <div
          key={mark}
          className={cn(
            'flex items-center gap-3 rounded-md px-2.5 py-1.5 transition-colors duration-300',
            lit && (rose ? 'bg-secondary-400/16' : 'bg-brand-400/18')
          )}
        >
          <span
            className={cn(
              'size-2 shrink-0 rounded-full transition-opacity duration-300',
              rose ? 'bg-secondary-300' : 'bg-brand-300',
              lit ? 'opacity-100' : 'opacity-40'
            )}
          />
          <dt className={rose ? 'text-secondary-300' : 'text-brand-300'}>{key}</dt>
          <dd className="ml-auto grid min-w-0 justify-items-end text-player-fg/70 tabular-nums">
            {TRACES.map((trace, version) => (
              <span
                key={version}
                data-showing={version === scene ? '' : undefined}
                className="max-w-full truncate [grid-area:1/1] opacity-0 blur-[3px] transition-[opacity,filter] duration-200 ease-[var(--ease-out-expo)] data-showing:opacity-100 data-showing:blur-none data-showing:duration-300 motion-reduce:blur-none"
              >
                {trace[row].value}
              </span>
            ))}
          </dd>
        </div>
      );
    })}
  </dl>
);

/** The clips the composite plays: the published render, and the same render encoded for seeking. */
const CLIP = { play: '/videos/showcase/type-impact.mp4', scrub: '/videos/showcase/type-impact-scrub.mp4' };

/**
 * What drives the composite's render. The scroll plays it wherever scroll-linked motion runs: pinned on
 * desktop, as its screen passes on phones. With no driver (the prerender, reduced motion) it plays on its own,
 * behind the play button.
 */
const useCompositeRender = () => {
  const driver = useScrollDriver();
  const pinned = useMediaQuery(PINNED_QUERY);
  const scrub: ScrubMode | null = driver && (pinned ? 'pinned' : 'pass');
  const playback = useSamplePlayback(LENGTH, scrub === null);
  const trackRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const scrubbed = useSampleScrub({
    mode: scrub,
    track: trackRef,
    figure: playback.viewRef,
    screen: screenRef,
    video: playback.videoRef,
    playhead: playback.playheadRef,
    length: LENGTH,
  });
  const { scene, phase } = scrub ? scrubbed : playback;

  return { scrub, playback, scene, phase, trackRef, screenRef };
};

/**
 * The render on its film screen. Scrubbed, the scroll is the control; playing on its own, the play button and
 * a click on the frame are. Nothing streams until the frame is near (scrubbed) or on screen and playing; until
 * then, the poster.
 */
const SampleVideo = ({
  scrub,
  playback: { videoRef, playing, toggle, videoEvents },
}: {
  scrub: ScrubMode | null;
  playback: ReturnType<typeof useSamplePlayback>;
}) => {
  const { t } = useTranslation('home');

  if (scrub) {
    return (
      <FilmScreen paused={false}>
        <video
          ref={videoRef}
          muted
          playsInline
          preload="none"
          poster="/videos/showcase/type-impact.webp"
          aria-label={t('engine.videoAria')}
          className="absolute inset-0 size-full object-cover"
        >
          <source src={CLIP.scrub} type="video/mp4" />
        </video>
      </FilmScreen>
    );
  }

  return (
    <FilmScreen paused={!playing}>
      <video
        ref={videoRef}
        muted
        loop
        playsInline
        preload="none"
        poster="/videos/showcase/type-impact.webp"
        aria-label={t('engine.videoAria')}
        onClick={toggle}
        className="absolute inset-0 size-full object-cover"
        {...videoEvents}
      >
        <source src={CLIP.play} type="video/mp4" />
      </video>
      <button
        type="button"
        onClick={toggle}
        aria-label={t('engine.play')}
        aria-pressed={playing}
        className="absolute right-3 bottom-4 z-10 grid size-11 place-items-center rounded-full bg-player-ink/70 text-player-fg ring-1 ring-player-fg/20 backdrop-blur-sm transition-[background-color,transform] duration-200 hover:bg-player-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 active:scale-95 [&_svg]:size-4"
      >
        {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
      </button>
    </FilmScreen>
  );
};

/**
 * One framed composite: the template on the left, the render it compiles to on the right, joined at the seam by
 * a "compiles to" pill (in the title bars on desktop, so it reads template.json → type-impact.mp4 and never
 * covers the screen). Both are screens on the player ink, in both themes. While the render plays, the excerpt
 * follows it section by section: the values that differ change in place, the lines driving the current moment
 * light up, and the timeline and the trace under the render say the same thing. As it scrolls in, the two
 * screens slide together (composite-join.css).
 */
const TemplateToRender = () => {
  const { t } = useTranslation('home');
  const { scrub, playback, scene, phase, trackRef, screenRef } = useCompositeRender();
  const { viewRef, playheadRef } = playback;
  const paneRef = useRef<HTMLDivElement>(null);
  const join = useCompositeJoin(viewRef, paneRef);

  return (
    // Pinned, the track is the figure plus the scroll the render plays over; the figure sticks while it passes.
    <div ref={trackRef}>
      <figure
        ref={viewRef}
        data-join={join ?? undefined}
        data-scrub={scrub ?? undefined}
        className={cn(
          'composite relative isolate',
          scrub === 'pinned' && 'sticky top-20 origin-top [scale:var(--fit,1)]'
        )}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-6 -z-10 rounded-[2.5rem] bg-linear-to-tr from-brand-500/16 via-brand-400/6 to-secondary-400/14 blur-2xl"
        />
        <div className="grid lg:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="composite-code min-w-0 overflow-hidden rounded-t-2xl bg-player-ink shadow-xl shadow-brand-900/15 ring-1 ring-foreground/10 lg:rounded-tr-none lg:rounded-l-2xl">
            <PanelBar icon={<Braces />} label={t('engine.snippetLabel')} />
            <ExcerptLines
              excerpts={SCENES}
              active={scene}
              ariaLabel={t('engine.snippetAria')}
              lit={LIT[phase]}
              className="py-4 sm:py-5 lg:leading-[1.6]"
            />
          </div>

          <div
            ref={paneRef}
            className="composite-render relative flex min-w-0 flex-col rounded-b-2xl border-t border-player-fg/10 bg-player-ink pt-5 shadow-xl shadow-brand-900/15 ring-1 ring-foreground/10 lg:rounded-bl-none lg:rounded-r-2xl lg:border-t-0 lg:border-l lg:pt-0"
          >
            <span className="composite-pill brand-gradient absolute left-1/2 top-0 z-10 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] whitespace-nowrap text-player-ink shadow-lg shadow-brand-900/30 ring-4 ring-player-ink lg:left-0 lg:top-5 [&_svg]:size-3.5">
              {t('engine.compilesTo')}
              <ArrowDown aria-hidden="true" className="composite-arrow-y lg:hidden" />
              <ArrowRight aria-hidden="true" className="composite-arrow-x hidden lg:block" />
            </span>
            {/* On desktop the pill sits on this bar's left edge, so the file name starts clear of it. */}
            <PanelBar icon={<Film />} label="type-impact.mp4" detail={`${LENGTH.toFixed(1)} s`} className="lg:pl-24" />
            {/* The screen shares the code's first line, with its timeline and trace kept with it as one group: the
              render reads level with the template that drives it instead of floating in the middle of the pane. */}
            <div className="flex flex-1 flex-col p-4 sm:p-6 lg:pt-5">
              <div ref={screenRef}>
                <SampleVideo scrub={scrub} playback={playback} />
              </div>
              <SampleTimeline playheadRef={playheadRef} scene={scene} phase={phase} />
              <SampleTrace scene={scene} phase={phase} />
            </div>
          </div>
        </div>
        <figcaption className="mx-auto mt-5 max-w-xl text-center text-sm leading-relaxed text-muted-foreground text-balance">
          {t('engine.caption')}
        </figcaption>
      </figure>
      {scrub === 'pinned' && <div aria-hidden="true" className="h-[160vh]" />}
    </div>
  );
};

/**
 * The template up close: the composite, then the two ways further in, its schema and the full sample. It sits
 * under the agents pillar, as the JSON an agent writes beside the video LeClap renders from it.
 */
export const TemplateComposite = () => {
  const { t } = useTranslation('home');

  return (
    <div>
      <TemplateToRender />
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
        <Button asChild variant="link" className="group gap-1 px-3 [&_svg]:size-4">
          <a href="/doc/schema">
            {t('engine.schemaLink')}
            <ArrowRight className="transition-transform group-hover:translate-x-0.5" />
          </a>
        </Button>
        <Button asChild variant="link" className="group gap-1 px-3 [&_svg]:size-4">
          <a href="/showcase/type-impact">
            {t('engine.sampleLink')}
            <ArrowRight className="transition-transform group-hover:translate-x-0.5" />
          </a>
        </Button>
      </div>
    </div>
  );
};

// The page's first pillar is the whole idea in one scrubbed gesture: write, compile, render, fan out, verify.
export const TemplateEngineSection = () => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="template-engine"
      eyebrow={t('engine.eyebrow')}
      title={t('engine.title')}
      subtitle={t('engine.subtitle')}
      intro={<ConceptScroll />}
    />
  );
};
