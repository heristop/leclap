import type { CSSProperties, RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { FilmScreen } from '@/presentation/components/film-frame';
import { ArrowDown, ArrowRight, Braces, Film, Pause, Play } from '@/presentation/components/icons';
import { Button, Reveal } from '@/presentation/components/ui';
import { CodeLines, PanelBar } from './code-block';
import { ConceptScroll } from './concept-scroll';
import { markExcerptLines, type ExcerptMark, type ExcerptPhase } from './code-tokens.logic';
import { PillarSection } from './pillar-section';
import { useSamplePlayback } from './use-sample-playback';

// An excerpt of examples/motion-design/type-impact (the sample published at /showcase/type-impact): its first
// section and its first animated title, trimmed to the keys that drive what the render shows in its first
// 3.2 s. It is real descriptor JSON, not pseudo-code: the same keys the schema at /doc/schema lists.
const TEMPLATE_EXCERPT = `{
  "global": { "orientation": "landscape", "fps": 30 },
  "sections": [
    {
      "name": "impact",
      "type": "color_background",
      "options": {
        "backgroundColor": "#141416",
        "duration": 3.2
      },
      "filters": [
        {
          "type": "drawtext",
          "values": {
            "text": { "en": "MOVE" },
            "fontfile": "BebasNeue.ttf",
            "fontsize": 250
          },
          "reveal": {
            "type": "slide-right",
            "delay": 0.04,
            "duration": 0.38,
            "easing": "ease-out-back"
          }
        }
      ]
    }
  ]
}`;

const EXCERPT_MARKS = markExcerptLines(TEMPLATE_EXCERPT.split('\n'));

/** The lines lit while the render is on each moment: the title arriving, then holding, then later sections. */
const LIT: Record<ExcerptPhase, readonly ExcerptMark[]> = {
  reveal: ['reveal', 'text'],
  hold: ['text', 'section'],
  later: [],
};

// The sample's three sections, as its template names them (identifiers, never translated). The excerpt is the
// first; the other two are on the timeline so the render's later seconds are accounted for.
const SECTIONS = [
  { name: 'impact', duration: 3.2 },
  { name: 'counterpoint', duration: 3.2 },
  { name: 'hold', duration: 3.4 },
] as const;
const LENGTH = SECTIONS.reduce((total, { duration }) => total + duration, 0);
/** The reveal's window inside the first section: from 0.04 s, for 0.38 s. */
const REVEAL_WINDOW = { left: `${(0.04 / 3.2) * 100}%`, width: `${(0.38 / 3.2) * 100}%` };

/**
 * Under the render, its sections as a strip: the excerpt's section in lavender with its reveal in rose, the
 * same pair the excerpt's lit lines take, and a playhead the frame loop moves through `--playhead`.
 */
const SampleTimeline = ({
  playheadRef,
  phase,
}: {
  playheadRef: RefObject<HTMLDivElement | null>;
  phase: ExcerptPhase;
}) => (
  <div aria-hidden="true" className="mt-4 font-mono text-[0.6875rem] text-player-fg/55">
    <div
      ref={playheadRef}
      className="relative flex h-8 overflow-hidden rounded-md"
      style={{ '--playhead': 0 } as CSSProperties}
    >
      {SECTIONS.map(({ name, duration }, index) => (
        <div
          key={name}
          className={cn(
            'relative flex min-w-0 items-center px-2 transition-colors duration-300',
            index > 0 && 'border-l-2 border-player-ink',
            index === 0 && 'text-brand-200',
            index === 0 && (phase === 'later' ? 'bg-brand-400/16' : 'bg-brand-400/30'),
            index > 0 && 'bg-player-fg/[0.06]'
          )}
          style={{ flexGrow: duration, flexBasis: 0 }}
        >
          {index === 0 && (
            <span
              className={cn(
                'absolute bottom-0 h-1 rounded-full transition-colors duration-300',
                phase === 'reveal' ? 'bg-secondary-300' : 'bg-secondary-400/45'
              )}
              style={REVEAL_WINDOW}
            />
          )}
          <span className="relative truncate pl-1">{name}</span>
        </div>
      ))}
      <span className="absolute inset-y-0 left-[calc(var(--playhead)*100%)] w-0.5 -translate-x-1/2 rounded-full bg-player-fg shadow-[0_0_0_1px_var(--color-player-ink)]" />
    </div>
    <div className="mt-1.5 flex justify-between tabular-nums">
      <span>0 s</span>
      <span>{LENGTH.toFixed(1)} s</span>
    </div>
  </div>
);

// The excerpt's three marks, read back as the render's own facts: the same keys and values as the lit lines,
// each lit at the same moment. Identifiers and numbers only, so nothing here is translated.
const TRACE: { mark: Exclude<ExcerptMark, null>; key: string; value: string }[] = [
  { mark: 'text', key: 'text', value: '"MOVE"' },
  { mark: 'reveal', key: 'reveal', value: 'slide-right · 0.04 s → 0.42 s' },
  { mark: 'section', key: 'duration', value: '0 s → 3.2 s' },
];

const SampleTrace = ({ phase }: { phase: ExcerptPhase }) => (
  <dl aria-hidden="true" className="mt-5 grid gap-1 font-mono text-xs">
    {TRACE.map(({ mark, key, value }) => {
      const lit = LIT[phase].includes(mark);
      const rose = mark === 'reveal';

      return (
        <div
          key={key}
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
          <dd className="ml-auto truncate text-player-fg/70 tabular-nums">{value}</dd>
        </div>
      );
    })}
  </dl>
);

/**
 * One framed composite: the template on the left, the render it compiles to on the right, joined at the seam by
 * a "compiles to" pill (in the title bars on desktop, so it reads template.json → type-impact.mp4 and never
 * covers the screen). Both are screens on the player ink, in both themes. While the render plays, the lines
 * that drive the current moment light up, and the timeline under it shows where the excerpt's section ends.
 */
const TemplateToRender = () => {
  const { t } = useTranslation('home');
  const { viewRef, videoRef, playheadRef, playing, phase, toggle, videoEvents } = useSamplePlayback(LENGTH);

  return (
    <figure ref={viewRef} className="relative isolate">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 -z-10 rounded-[2.5rem] bg-linear-to-tr from-brand-500/16 via-brand-400/6 to-secondary-400/14 blur-2xl"
      />
      <div className="grid overflow-hidden rounded-2xl bg-player-ink shadow-xl shadow-brand-900/15 ring-1 ring-foreground/10 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="min-w-0">
          <PanelBar icon={<Braces />} label={t('engine.snippetLabel')} />
          <CodeLines
            code={TEMPLATE_EXCERPT}
            language="json"
            ariaLabel={t('engine.snippetAria')}
            marks={EXCERPT_MARKS}
            lit={LIT[phase]}
            numbered
            className="py-4 sm:py-5 lg:leading-[1.6]"
          />
        </div>

        <div className="relative flex min-w-0 flex-col border-t border-player-fg/10 pt-5 lg:border-t-0 lg:border-l lg:pt-0">
          <span className="brand-gradient absolute left-1/2 top-0 z-10 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] whitespace-nowrap text-player-ink shadow-lg shadow-brand-900/30 ring-4 ring-player-ink lg:left-0 lg:top-5 [&_svg]:size-3.5">
            {t('engine.compilesTo')}
            <ArrowDown aria-hidden="true" className="lg:hidden" />
            <ArrowRight aria-hidden="true" className="hidden lg:block" />
          </span>
          {/* On desktop the pill sits on this bar's left edge, so the file name starts clear of it. */}
          <PanelBar icon={<Film />} label="type-impact.mp4" detail={`${LENGTH.toFixed(1)} s`} className="lg:pl-24" />
          {/* The screen shares the code's first line, with its timeline and trace kept with it as one group: the
              render reads level with the template that drives it instead of floating in the middle of the pane. */}
          <div className="flex flex-1 flex-col p-4 sm:p-6 lg:pt-5">
            <FilmScreen paused={!playing}>
              {/* Nothing streams until the frame is on screen and starts playing; until then, the poster. */}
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
                <source src="/videos/showcase/type-impact.mp4" type="video/mp4" />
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
            <SampleTimeline playheadRef={playheadRef} phase={phase} />
            <SampleTrace phase={phase} />
          </div>
        </div>
      </div>
      <figcaption className="mx-auto mt-5 max-w-xl text-center text-sm leading-relaxed text-muted-foreground text-balance">
        {t('engine.caption')}
      </figcaption>
    </figure>
  );
};

export const TemplateEngineSection = () => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="template-engine"
      eyebrow={t('engine.eyebrow')}
      title={t('engine.title')}
      subtitle={t('engine.subtitle')}
      intro={
        <>
          {/* The whole idea in one scrubbed gesture first, then one template up close, line by line. */}
          <ConceptScroll />
          <Reveal className="mt-24 ease-[var(--ease-out-expo)] sm:mt-32">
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
          </Reveal>
        </>
      }
    />
  );
};
