import { MotionConfig } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Seo } from '@/presentation/components/Seo';
import { ArrowRight } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';
import { PillarSection } from '@/presentation/components/home/pillar-section';
import { Settle } from '@/presentation/components/home/settle';
import { TakeStrip } from '@/presentation/components/autotrim/take-strip';
import { AUTOTRIM_DEMO } from '@/presentation/components/autotrim/autotrim-demo';
import { AutotrimDemoPlayer } from '@/presentation/components/autotrim/autotrim-demo-player';
import {
  AutotrimFinePrint,
  AutotrimGoals,
  AutotrimLanguages,
  AutotrimQuality,
  AutotrimSteps,
  AutotrimUse,
} from '@/presentation/components/autotrim/autotrim-sections';
import { AUTOTRIM_DOCS_URL, AUTOTRIM_TEMPLATE_DOCS_URL } from '@/presentation/components/autotrim/autotrim-content';

const LINK =
  'group inline-flex min-h-11 items-center gap-1.5 rounded px-2 font-medium text-brand-700 underline decoration-brand-700/30 underline-offset-4 transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:text-brand-300 dark:decoration-brand-300/30 [&_svg]:size-4';

/** The claim, what it does in one line, the two ways on, then the take itself cutting its own hesitations. */
const Hero = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.hero' });

  return (
    <header className="mx-auto max-w-5xl px-4 pt-22 sm:px-6 sm:pt-24">
      <div className="mx-auto max-w-4xl text-center">
        <h1 className="font-display text-[length:var(--text-display-section)] font-bold uppercase leading-[0.95] tracking-[-0.015em] text-balance [&:not(:lang(en))]:leading-[1.16]">
          {t('title')}
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground text-balance sm:text-xl">
          {t('tagline')}
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Button asChild size="lg" className="group rounded-full lift">
            <a href="#demo">
              {t('listen')}
              <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-1" />
            </a>
          </Button>
          <Button asChild size="lg" variant="secondary" className="rounded-full">
            <a href="#use">{t('use')}</a>
          </Button>
        </div>
      </div>
      <div className="mt-14 sm:mt-16">
        <TakeStrip />
      </div>
    </header>
  );
};

const Cta = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.cta' });

  return (
    <section aria-labelledby="autotrim-cta" className="px-4 pt-28 pb-24 text-center sm:px-6 sm:pt-40 sm:pb-32">
      <Settle className="mx-auto max-w-3xl">
        <h2
          id="autotrim-cta"
          className="font-display text-[length:var(--text-display-xl)] font-bold uppercase leading-[0.95] tracking-[-0.015em] text-balance [&:not(:lang(en))]:leading-[1.16]"
        >
          {t('title')}
        </h2>
        <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground text-balance">{t('body')}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Button asChild size="lg" className="group rounded-full lift">
            <a href={AUTOTRIM_DOCS_URL}>
              {t('cli')}
              <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-1" />
            </a>
          </Button>
          <a href={AUTOTRIM_TEMPLATE_DOCS_URL} className={LINK}>
            {t('template')}
            <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
          </a>
        </div>
      </Settle>
    </section>
  );
};

// /autotrim: cutting spoken hesitations out of a talking-head video, picture and sound. The hero says it and shows
// it (a take folding its "um" away), the real before-and-after follows with sound, then the three passes, the
// measured quality, how to run it and in which languages, and what it will not do. Every block stands finished at
// rest, in the prerender and under reduced motion; the film loads only when asked for.
export const Autotrim = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage' });
  const { t: seo } = useTranslation('seo');

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[calc(100vh-4rem)] overflow-x-clip bg-background text-foreground">
        <Seo title={seo('autotrim.title')} description={seo('autotrim.description')} path="/autotrim" />
        <Hero />
        <PillarSection
          id="demo"
          title={t('demo.title')}
          subtitle={t('demo.subtitle')}
          intro={<AutotrimDemoPlayer demo={AUTOTRIM_DEMO} />}
        />
        <PillarSection id="how" title={t('how.title')} subtitle={t('how.subtitle')} intro={<AutotrimSteps />} />
        <PillarSection
          id="quality"
          title={t('quality.title')}
          subtitle={t('quality.subtitle')}
          intro={<AutotrimQuality />}
        />
        <PillarSection
          id="use"
          title={t('use.title')}
          subtitle={t('use.subtitle')}
          intro={
            <>
              <AutotrimGoals />
              <AutotrimUse />
              <AutotrimLanguages />
            </>
          }
        />
        <PillarSection
          id="limits"
          title={t('limits.title')}
          subtitle={t('limits.subtitle')}
          intro={<AutotrimFinePrint />}
        />
        <Cta />
      </div>
    </MotionConfig>
  );
};
