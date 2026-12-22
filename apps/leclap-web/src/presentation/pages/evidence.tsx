import type { CSSProperties } from 'react';
import { MotionConfig } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Seo } from '@/presentation/components/Seo';
import { ArrowRight, Github } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';
import { EvidenceScroll } from '@/presentation/components/evidence/evidence-scroll';
import { EvidenceCapabilities } from '@/presentation/components/evidence/evidence-capabilities-list';
import { EvidenceTrust } from '@/presentation/components/evidence/evidence-trust';
import { EVIDENCE_CLIPS } from '@/presentation/components/evidence/evidence-clips';
import { EvidenceStartSteps } from '@/presentation/components/evidence/evidence-start-steps';
import { FilmPlayer } from '@/presentation/components/home/film-player';
import { filmAsset, filmLang } from '@/presentation/components/home/films';
import { PillarSection } from '@/presentation/components/home/pillar-section';
import { usePromoOrientation } from '@/presentation/components/home/use-promo-orientation';
import { Reveal } from '@/presentation/components/home/reveal';
import { Settle } from '@/presentation/components/home/settle';

const EXAMPLE_URL = 'https://github.com/heristop/leclap/tree/main/examples/agentic-pr-video';

const LINK =
  'group inline-flex min-h-11 items-center gap-1.5 rounded px-2 font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-4 transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:text-brand-300 dark:decoration-brand-300/30 [&_svg]:size-4';

/** The opening: the claim, what happens, and the two ways in (watch the clips, or take the template). */
const Hero = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <header className="mx-auto max-w-4xl px-4 pt-22 text-center sm:px-6 sm:pt-24">
      <p className="-mr-[0.3em] text-xs font-semibold uppercase tracking-[0.3em] text-brand-700 dark:text-brand-300">
        {t('hero.eyebrow')}
      </p>
      <h1 className="mt-4 font-display text-[length:var(--text-display-section)] font-bold uppercase leading-[0.95] tracking-[-0.015em] text-balance [&:not(:lang(en))]:leading-[1.16]">
        {t('hero.title')}
      </h1>
      <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-gray-400 text-balance sm:text-xl">
        {t('hero.tagline')}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button asChild size="lg" className="group rounded-full lift">
          <a href="#clips">
            {t('hero.watch')}
            <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-1" />
          </a>
        </Button>
        <Button asChild size="lg" variant="secondary" className="rounded-full">
          <a href="/showcase/pr-evidence">{t('hero.recipe')}</a>
        </Button>
      </div>
    </header>
  );
};

/**
 * The two kinds of clip, side by side: the demo shop's change as a comparison (desktop, then phone), and a
 * walkthrough of its new cart. Each says in one line when to reach for it. Both are 16:9, so the box is reserved, and
 * both loop muted while in view, like the film above: nothing covers the picture until a pointer asks for the controls.
 */
const Clips = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });
  const { t: home } = useTranslation('home');

  return (
    <PillarSection
      id="clips"
      eyebrow={t('clips.eyebrow')}
      title={t('clips.title')}
      subtitle={t('clips.subtitle')}
      intro={
        <ul className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-2 lg:gap-8">
          {EVIDENCE_CLIPS.map(({ id, file }, index) => (
            <li key={id}>
              <Reveal
                className="[--reveal-step:0] lg:[--reveal-step:var(--column)]"
                style={{ '--column': index } as CSSProperties}
              >
                <FilmPlayer
                  still
                  film={{
                    mp4: `/videos/home/evidence/${file}.mp4`,
                    poster: `/videos/home/evidence/${file}.webp`,
                  }}
                  title={t(`clips.items.${id}.title`)}
                  labels={{ play: home('film.play'), pause: home('film.pause') }}
                />
                <div className="mt-6 text-center lg:text-left">
                  <h3 className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em] text-balance">
                    {t(`clips.items.${id}.kind`)}
                  </h3>
                  <p className="mt-2 text-base font-medium leading-relaxed text-foreground text-pretty">
                    {t(`clips.items.${id}.when`)}
                  </p>
                  <p className="mt-2 text-base leading-relaxed text-gray-400 text-pretty">
                    {t(`clips.items.${id}.body`)}
                  </p>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      }
    />
  );
};

/** What the cursor, the sound, the privacy and the brand add, listed as short user benefits. */
const Capabilities = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <PillarSection
      id="capabilities"
      eyebrow={t('capabilities.eyebrow')}
      title={t('capabilities.title')}
      subtitle={t('capabilities.subtitle')}
      intro={<EvidenceCapabilities />}
    />
  );
};

/** Why a reviewer can trust the clip, each claim beside its proof, and where LeClap's job stops. */
const Trust = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <PillarSection
      id="trust"
      eyebrow={t('trust.eyebrow')}
      title={t('trust.title')}
      subtitle={t('trust.subtitle')}
      intro={<EvidenceTrust />}
    />
  );
};

/** What an evidence video is, in one self-contained answer (the section's subtitle), then the four steps to make one. */
const Start = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.start' });

  return (
    <PillarSection
      id="start"
      eyebrow={t('eyebrow')}
      title={t('title')}
      subtitle={t('subtitle')}
      intro={<EvidenceStartSteps />}
    />
  );
};

const Cta = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <section aria-labelledby="evidence-cta" className="px-4 pt-28 pb-24 text-center sm:px-6 sm:pt-40 sm:pb-32">
      <Settle className="mx-auto max-w-3xl">
        <h2
          id="evidence-cta"
          className="font-display text-[length:var(--text-display-xl)] font-bold uppercase leading-[0.95] tracking-[-0.015em] text-balance [&:not(:lang(en))]:leading-[1.16]"
        >
          {t('cta.title')}
        </h2>
        <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-gray-400 text-balance">{t('cta.body')}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Button asChild size="lg" className="group rounded-full lift">
            <a href={EXAMPLE_URL}>
              <Github aria-hidden="true" />
              {t('cta.example')}
            </a>
          </Button>
          <a href="/doc/agents" className={LINK}>
            {t('cta.agents')}
            <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
          </a>
        </div>
      </Settle>
    </section>
  );
};

/**
 * The 58-second agentic development film, straight under the hero's buttons so the first screen carries a moving
 * picture of the claim: the whole flow, user story to preview, for a visitor who would rather watch than scroll.
 * It plays muted once it is in view, as the landing's films do. Localised cut and captions; a phone held upright
 * gets the 9:16 cut. The player's labels are the home film's.
 */
const Film = () => {
  const { t, i18n } = useTranslation('showcase', { keyPrefix: 'evidencePage.film' });
  const { t: home } = useTranslation('home');
  const orientation = usePromoOrientation();
  const film = filmAsset('agentic', i18n.resolvedLanguage, orientation);

  return (
    <section id="film" aria-label={t('name')} className="scroll-mt-20 mx-auto mt-10 w-full max-w-6xl px-4 sm:px-6">
      {/* Keyed by the cut, so a language switch or a turned phone starts the new one fresh. */}
      <FilmPlayer
        key={film.mp4}
        film={film}
        shape={orientation}
        title={t('name')}
        badge={t('badge')}
        captionsLabel={home('film.captions')}
        captionsLang={filmLang(i18n.resolvedLanguage)}
        labels={{ play: home('film.play'), pause: home('film.pause'), captions: home('film.captionsToggle') }}
      />
      <p className="mx-auto mt-6 max-w-2xl text-center text-base leading-relaxed text-muted-foreground text-balance">
        {t('subtitle')}
      </p>
    </section>
  );
};

// /evidence: the homepage's "pull request evidence in CI" card, told in full. The hero states it with the film
// under it, one pull request fills in as the page scrolls (the landing's scroll system, pinned on desktop, panel by
// panel on a phone), the two kinds of clip follow (a comparison and a walkthrough), then what the cursor, the sound, the redaction and the brand add, then why the clip can be trusted,
// each claim beside its proof, what an evidence video is and the four steps to make one, and how to start. Every block stands finished at rest, in the prerender and under
// reduced motion. overflow-x-clip, not overflow-hidden, so the pinned stage still sticks.
export const Evidence = () => {
  // Its own translator: the page copy's is scoped to `evidencePage`, which would turn these keys into
  // `evidencePage.evidence.title`.
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });
  const { t: seo } = useTranslation('seo');

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[calc(100vh-4rem)] overflow-x-clip bg-background text-foreground">
        <Seo
          title={seo('evidence.title')}
          description={seo('evidence.description')}
          imageAlt={seo('evidence.imageAlt')}
          path="/evidence"
        />
        <Hero />
        <Film />
        <PillarSection
          id="flow"
          eyebrow={t('flow.eyebrow')}
          title={t('flow.title')}
          subtitle={t('flow.subtitle')}
          intro={<EvidenceScroll />}
        />
        <Clips />
        <Capabilities />
        <Trust />
        <Start />
        <Cta />
      </div>
    </MotionConfig>
  );
};
