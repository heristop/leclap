import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowRight, Shield, Play as PlayIcon } from '@/presentation/components/icons';
import { useIconHover } from '@/presentation/components/icons/useIconHover';
import { Button } from '@/presentation/components/ui';
import { KineticHeading } from '@/presentation/components/kinetic';
import { useInView } from '@/hooks/useInView';
import { usePointerGlow } from '@/hooks/usePointerGlow';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useSound } from '@/hooks/use-sound';
import { OPEN_ONBOARDING_EVENT } from '@/hooks/useOnboarding';
import { HeroStage } from './hero-stage';
import { HeroViewfinder } from './hero-viewfinder';
import { HeroTimeline } from './hero-timeline';
import { useHeroPlayhead } from './use-hero-playhead';
import { USE_CASES } from './use-cases';

// The reference pages the hero points at, by the translation key of their anchor.
const HERO_DOC_LINKS = [
  { id: 'schema', href: '/doc/schema' },
  { id: 'engine', href: '/doc/engine' },
  { id: 'mcp', href: '/doc/mcp' },
  { id: 'cli', href: '/doc/cli' },
] as const;
const HERO_LINK_CLASS =
  'inline-flex min-h-11 items-center rounded px-1 text-gray-300 underline decoration-brand-300/40 underline-offset-4 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40';

// Each word lands on a beat; the gradient rule follows the final word.
// A glimpse of what people build, under the claim: five of the use-case renders, one link down to their section.
const HERO_USE_CASES = ['promo', 'listing', 'speaker', 'data', 'evidence'].flatMap(
  (id) => USE_CASES.find((useCase) => useCase.id === id)?.posters.slice(0, 1) ?? []
);

const BEAT_STAGGER = 0.065;
const wordCount = (text: string): number => text.trim().split(/\s+/).length;

// The homepage hero as LeClap's own program monitor: the film plays behind the glass, framed by
// viewfinder brackets, an on-device tally and a live SMPTE timecode — and the timeline at the foot
// of the frame is a real scrubber that seeks it. Oversized kinetic Oswald type carries the message;
// the brand gradient is reserved for the playhead, the rule and the CTA, per the kinetic-editorial
// rules. Pointer parallax (via --mx/--my) gives the layers depth; every motion settles under
// prefers-reduced-motion. The monitor has its own pause: it holds the film and stills the ambient
// loops (aurora, raster, tally, the kicker's pan), which also rest whenever the hero is off-screen.
// Under reduced motion the monitor starts paused, and the film only plays if the visitor asks.
export const CinematicHero = () => {
  const { t } = useTranslation('home');
  const reduced = useReducedMotion();
  const { ref: playRef, hoverProps: playHoverProps } = useIconHover();
  // Toggles as the hero enters/leaves the viewport so playback + the playhead loop stop off-screen.
  const [inViewRef, heroInView] = useInView<HTMLElement>({ once: false, threshold: 0 });
  // Whether the hero still fills the top half of the screen: its film is only heard then, so it never talks
  // over the film section rising beneath it.
  const [topHalfRef, holdsTopHalf] = useInView<HTMLElement>({
    once: false,
    threshold: 0,
    rootMargin: '0px 0px -50% 0px',
  });
  const { ref: glowRef, glowProps } = usePointerGlow<HTMLElement>(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  // The visitor's own pause or play, which sticks until they press again. Until they choose, the film
  // plays unless they asked for reduced motion, in which case it waits for an explicit play.
  const [held, setHeld] = useState<boolean | null>(null);
  const holding = held ?? reduced;
  const { timecodeRef, scrubRef, onScrub, onScrubKey, scrubbing, scrubHandlers } = useHeroPlayhead(videoRef, {
    active: heroInView && !holding,
    describe: (seconds, total) => t('hero.scrubValue', { seconds, total }),
  });

  // The landing's one sound: this switch turns it on or off for every video on the page, and the deck's clap
  // and ticks follow it too.
  const { enabled: soundEnabled, toggle: toggleSound, clap, tick } = useSound();

  // The deck ticks as the playhead steps — silent unless the visitor switched sound on.
  const onTimelineScrub = (event: ChangeEvent<HTMLInputElement>) => {
    tick();
    onScrub(event);
  };

  const onTimelineKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (onScrubKey(event)) tick();
  };

  const setHeroRef = (node: HTMLElement | null) => {
    inViewRef.current = node;
    topHalfRef.current = node;
    glowRef.current = node;
  };

  // Settle the parallax planes back to center when the pointer leaves the stage.
  const onPointerLeave = () => {
    glowProps.onPointerLeave();
    glowRef.current?.style.setProperty('--mx', '50%');
    glowRef.current?.style.setProperty('--my', '50%');
  };

  const headline = t('hero.headlineA');
  const ruleDelay = Math.min(wordCount(headline) * BEAT_STAGGER, 0.5) + 0.1;

  return (
    <section
      ref={setHeroRef}
      onPointerMove={glowProps.onPointerMove}
      onPointerLeave={onPointerLeave}
      // Read by index.css to still the ambient loops while the monitor is paused or scrolled away.
      data-paused={holding || !heroInView ? 'true' : undefined}
      // Read by the header: the monitor stays dark in both themes, so the header does too while over it.
      data-landing-hero=""
      // svh (not vh) so the stage doesn't jump as mobile browsers collapse their address bar. The monitor is
      // dark in both themes; on the light page its foot is rounded, so it reads as a screen set on the page
      // like the frames below it (the section carries `.dark` itself, hence the root-theme selector).
      className="dark relative flex min-h-[92svh] items-center justify-center overflow-hidden bg-background text-foreground [:root:not(.dark)_&]:rounded-b-lg sm:[:root:not(.dark)_&]:rounded-b-xl"
    >
      <HeroStage
        videoRef={videoRef}
        reduced={reduced}
        inView={heroInView}
        paused={holding || scrubbing}
        audible={soundEnabled && holdsTopHalf}
      />
      {/* The tally already carries the brand via the hero.tally copy ("LeClap · On-device"). */}
      <HeroViewfinder
        timecodeRef={timecodeRef}
        soundEnabled={soundEnabled}
        onToggleSound={toggleSound}
        paused={holding}
        onTogglePause={() => {
          setHeld(!holding);
        }}
      />

      {/* On phones the copy is taller than the stage, so it can no longer be centred away from the
          chrome: the top padding has to clear the tally and transport row itself (viewfinder top-20 +
          the row's own top-4 + its height), and the bottom padding has to clear the timeline. The
          chrome layers above this box (z-20), so its padding never covers the controls. */}
      <div className="container relative z-10 mx-auto px-4 pb-24 pt-40 text-center sm:px-8 sm:pb-32 sm:pt-40">
        {/* The type follows the pointer a touch (opposite the footage) so the stage reads as depth.
            max-w-6xl keeps the longer localized lines (fr/es/it) on one row each at desktop widths. */}
        <div className="hero-parallax mx-auto max-w-6xl [--parallax:0.018]">
          {/* Brand kicker — the one place gradient type is allowed; the claim keeps the H1. The
              animated pan is the old wordmark's treatment at kicker scale; the global reduced-motion
              reset stills it to a static gradient. The entrance lives on the wrapper because both
              `fade-in` and the pan set the `animation` shorthand — stacked on one node, one wins. */}
          <p className="fade-in mb-5 text-xs font-bold uppercase tracking-[0.2em] sm:text-sm sm:tracking-[0.35em]">
            <span className="text-gradient-animated">{t('hero.eyebrow')}</span>
          </p>
          {/* Each word lands on the stagger, and the lines break between the claim's sentences only. The claim
              is real text (one copy, spaced) rather than an aria-label, so translation, reader mode, braille and
              plain-text extraction keep it, and read it once.
              Where the call wraps, the other languages get a row gap on top of the heading's 0.98 leading, so a
              cedilla (ÇA) or an accent (CÁMARA) clears the line beside it (see SectionHeading). */}
          <h1>
            <KineticHeading
              as="span"
              plainText
              text={headline}
              level="mega"
              align="center"
              uppercase
              phrases
              stagger={BEAT_STAGGER}
              className="[&:not(:lang(en))]:gap-y-[0.18em]"
            />
          </h1>

          {/* The gradient rule — the one brand-gradient stroke of the composition, growing from the
              center out to both edges (default transform origin) once the words have settled. */}
          <motion.span
            aria-hidden="true"
            className="brand-gradient mx-auto mt-6 block h-[3px] w-40 rounded-full"
            initial={reduced ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: reduced ? 0 : 0.35, delay: reduced ? 0 : ruleDelay, ease: [0.16, 1, 0.3, 1] }}
          />

          <p
            className="fade-in mx-auto mt-6 max-w-2xl text-lg leading-relaxed sm:text-xl"
            style={{ animationDelay: '0.25s' }}
          >
            {t('hero.subtagline')}
          </p>
        </div>

        {/* What comes out, before any button: real renders from the use cases below, as one quiet link to them. */}
        <a
          href="#use-cases"
          className="fade-in group mx-auto mt-7 flex w-fit max-w-full flex-col items-center gap-2.5 rounded-xl p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          style={{ animationDelay: '0.3s' }}
        >
          <span className="flex gap-2">
            {HERO_USE_CASES.map(({ src }) => (
              <img
                key={src}
                src={src}
                alt=""
                width={160}
                height={90}
                decoding="async"
                className="aspect-video w-16 rounded-md object-cover ring-1 ring-white/15 transition-transform duration-300 ease-[var(--ease-out-expo)] group-hover:-translate-y-0.5 sm:w-20"
              />
            ))}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-gray-300 transition-colors group-hover:text-white [&_svg]:size-3.5">
            {t('useCases.title')}
            <ArrowDown aria-hidden="true" className="transition-transform group-hover:translate-y-0.5" />
          </span>
        </a>

        <div
          className="fade-in mx-auto mt-7 grid max-w-2xl gap-5 sm:grid-cols-2 sm:gap-8"
          style={{ animationDelay: '0.35s' }}
        >
          <div className="flex flex-col items-center gap-3">
            <Button
              asChild
              size="lg"
              className="group h-auto min-h-12 w-full whitespace-normal rounded-full py-3 text-balance"
            >
              <Link to="/doc/agents" onClick={clap} aria-describedby="agent-path-hint">
                {t('hero.startCreating')}
                <ArrowRight className="transition-transform group-hover:translate-x-1 motion-reduce:transform-none" />
              </Link>
            </Button>
            <p id="agent-path-hint" className="text-sm leading-relaxed text-gray-300">
              {t('hero.agentHint')}
            </p>
          </div>
          <div className="flex flex-col items-center gap-3">
            <Button
              id="browser-demo"
              type="button"
              variant="outline"
              size="lg"
              aria-describedby="browser-demo-hint"
              onClick={() => {
                globalThis.dispatchEvent(new Event(OPEN_ONBOARDING_EVENT));
              }}
              className="h-auto min-h-12 w-full scroll-mt-32 whitespace-normal rounded-full border-brand-300/40 bg-background/60 py-3 text-balance"
              {...playHoverProps}
            >
              <PlayIcon ref={playRef} size={16} />
              {t('hero.seeHow')}
            </Button>
            <p id="browser-demo-hint" className="max-w-xs text-sm leading-relaxed text-gray-300">
              {t('hero.demoHint')}
            </p>
          </div>
        </div>

        {/* Straight to the reference: descriptive anchors for readers and crawlers alike. The /doc pages are
            English-only and canonical at the site root, so they are plain links to those URLs rather than
            router links that would prefix the visitor's language. */}
        <nav
          aria-label={t('hero.links.label')}
          className="fade-in mx-auto mt-7 flex max-w-3xl flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm"
          style={{ animationDelay: '0.4s' }}
        >
          {HERO_DOC_LINKS.map(({ id, href }) => (
            <a key={id} href={href} className={HERO_LINK_CLASS}>
              {t(`hero.links.${id}`)}
            </a>
          ))}
          <Link to="/compare/remotion" className={HERO_LINK_CLASS}>
            {t('hero.links.compare')}
          </Link>
        </nav>

        <p
          className="fade-in mt-5 flex items-center justify-center gap-2 text-sm text-gray-400"
          style={{ animationDelay: '0.45s' }}
        >
          <Shield className="size-4 shrink-0 text-brand-300" aria-hidden="true" />
          {t('hero.privacy')}
        </p>
      </div>

      <HeroTimeline scrubRef={scrubRef} onScrub={onTimelineScrub} onKeyDown={onTimelineKey} handlers={scrubHandlers} />
    </section>
  );
};
