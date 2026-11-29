import { MotionConfig } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Seo } from '@/presentation/components/Seo';
import { ArrowRight, ArrowUpRight, Github } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';
import { VideoPlayer } from '@/presentation/components/player/video-player';
import { EvidenceScroll } from '@/presentation/components/evidence/evidence-scroll';
import { EVIDENCE_CLIPS, PULL_URL } from '@/presentation/components/evidence/evidence-clips';
import { FilmPlayer } from '@/presentation/components/home/film-player';
import { filmAsset, filmLang } from '@/presentation/components/home/films';
import { PillarSection } from '@/presentation/components/home/pillar-section';
import { usePromoOrientation } from '@/presentation/components/home/use-promo-orientation';
import { Settle } from '@/presentation/components/home/settle';

const EXAMPLE_URL = 'https://github.com/heristop/leclap/tree/main/examples/agentic-pr-video';

const TRUST = ['real', 'validated', 'deterministic', 'tokens'] as const;

const LINK =
  'group inline-flex min-h-11 items-center gap-1.5 rounded px-2 font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-4 transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:text-brand-300 dark:decoration-brand-300/30 [&_svg]:size-4';

/** The opening: the claim, what happens, and the two ways in (watch the clips, or take the template). */
const Hero = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <header className="mx-auto max-w-4xl px-4 pt-32 text-center sm:px-6 sm:pt-40">
      <p className="-mr-[0.3em] text-xs font-semibold uppercase tracking-[0.3em] text-brand-700 dark:text-brand-300">
        {t('hero.eyebrow')}
      </p>
      <h1 className="mt-5 font-display text-[length:var(--text-display-section)] font-bold uppercase leading-[0.95] tracking-[-0.015em] text-balance [&:not(:lang(en))]:leading-[1.16]">
        {t('hero.title')}
      </h1>
      <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-gray-400 text-balance sm:text-xl">
        {t('hero.tagline')}
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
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

/** The pull request number in mono, or the preview's chip: what the clip is, before what it shows. */
const ClipTag = ({ pr }: { pr?: number }) => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  if (pr) return <span className="shrink-0 font-mono text-sm tabular-nums text-muted-foreground">#{pr}</span>;

  return (
    <span className="shrink-0 self-center rounded-full px-2.5 py-0.5 font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-accent-700 ring-1 ring-accent-600/60 dark:text-accent-300 dark:ring-accent-400/50">
      {t('clips.preview')}
    </span>
  );
};

/**
 * Two renders of the demo shop's SHOP-123 change, both from a configuration file and the packaged evidence
 * template: the one pull request #202 ships, then a clearly labelled preview of the next iteration.
 */
const Clips = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <PillarSection
      id="clips"
      eyebrow={t('clips.eyebrow')}
      title={t('clips.title')}
      subtitle={t('clips.subtitle')}
      intro={
        <ul className="grid gap-x-6 gap-y-12 md:grid-cols-2">
          {EVIDENCE_CLIPS.map(({ id, pr, file }, index) => (
            <li key={id}>
              <Settle step={index}>
                <VideoPlayer
                  src={`/videos/home/evidence/${file}.mp4`}
                  poster={`/videos/home/evidence/${file}.webp`}
                  title={t(`clips.items.${id}.title`)}
                  label={pr ? `#${pr}` : t('clips.preview')}
                  className="aspect-video w-full overflow-hidden rounded-xl shadow-lg shadow-brand-900/10 ring-1 ring-foreground/10"
                  videoClassName="h-full w-full object-cover"
                />
                <div className="mt-4 flex items-baseline gap-3">
                  <ClipTag pr={pr} />
                  <h3 className="font-display text-lg font-bold uppercase leading-tight tracking-[0.02em] text-balance">
                    {t(`clips.items.${id}.title`)}
                  </h3>
                </div>
                <p className="mt-1.5 max-w-xl text-[0.9375rem] leading-relaxed text-gray-400 text-pretty">
                  {t(`clips.items.${id}.body`)}
                </p>
                {pr && (
                  <a href={`${PULL_URL}${pr}`} className={`${LINK} -ml-2 mt-1 text-sm`}>
                    {t('clips.open', { number: pr })}
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                )}
              </Settle>
            </li>
          ))}
        </ul>
      }
    />
  );
};

/** Why a reviewer can trust the clip, and where LeClap's job stops. */
const Trust = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });

  return (
    <PillarSection
      id="trust"
      eyebrow={t('trust.eyebrow')}
      title={t('trust.title')}
      subtitle={t('trust.subtitle')}
      intro={
        <Settle>
          <ul className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
            {TRUST.map((id) => (
              <li key={id} className="border-t border-divider pt-6">
                <h3 className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em]">
                  {t(`trust.items.${id}.title`)}
                </h3>
                <p className="mt-2 max-w-md leading-relaxed text-gray-400 text-pretty">{t(`trust.items.${id}.body`)}</p>
              </li>
            ))}
          </ul>
          <p className="mt-10 max-w-2xl text-sm leading-relaxed text-muted-foreground">{t('trust.boundary')}</p>
        </Settle>
      }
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

// /evidence: the homepage's "pull request evidence in CI" card, told in full. The hero states it, one pull request
// fills in as the page scrolls (the landing's scroll system, pinned on desktop, panel by panel on a phone), two
// renders of the demo shop's change from configuration follow, then why the clip can be trusted and how to start. Every block
// stands finished at rest, in the prerender and under reduced motion. overflow-x-clip, not overflow-hidden, so the
// pinned stage still sticks.
/**
 * The 50-second agentic development film: the whole flow, user story to preview, for a visitor who would rather
 * watch than scroll. Localised cut and captions; a phone held upright gets the 9:16 cut. The player's labels are
 * the home film's.
 */
const Film = () => {
  const { t, i18n } = useTranslation('showcase', { keyPrefix: 'evidencePage.film' });
  const { t: home } = useTranslation('home');
  const orientation = usePromoOrientation();
  const film = filmAsset('agentic', i18n.resolvedLanguage, orientation);

  return (
    <PillarSection
      id="film"
      eyebrow={t('eyebrow')}
      title={t('title')}
      subtitle={t('subtitle')}
      intro={
        // Keyed by the cut, so a language switch or a turned phone starts the new one fresh.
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
      }
    />
  );
};

export const Evidence = () => {
  // Its own translator: the page copy's is scoped to `evidencePage`, which would turn these keys into
  // `evidencePage.evidence.title`.
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage' });
  const { t: seo } = useTranslation('seo');

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[calc(100vh-4rem)] overflow-x-clip bg-background text-foreground">
        <Seo title={seo('evidence.title')} description={seo('evidence.description')} path="/evidence" />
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
        <Trust />
        <Cta />
      </div>
    </MotionConfig>
  );
};
