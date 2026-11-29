import { MotionConfig } from 'motion/react';
import { Seo } from '@/presentation/components/Seo';
import { CinematicHero } from '@/presentation/components/home/cinematic-hero';
import { FilmSection } from '@/presentation/components/home/film-section';
import { MobileDeepDive } from '@/presentation/components/home/mobile-deep-dive';
import { AgentsSection } from '@/presentation/components/home/agents-section';
import { DeterminismSection } from '@/presentation/components/home/determinism-section';
import { FaqSection } from '@/presentation/components/home/faq-section';
import { RenderTrack } from '@/presentation/components/home/render-track';
import { TemplateComposite, TemplateEngineSection } from '@/presentation/components/home/template-engine-section';
import { UseCasesSection } from '@/presentation/components/home/use-cases-section';
import { WhereSection } from '@/presentation/components/home/where-section';

// The landing follows the visitor's theme like the rest of the site: a lavender-grey page in light, near-black
// in dark. What stays dark in both is what is a screen: the hero's monitor over its film, the video frames and
// the phone, so in light they read as screens lit on a bright page. overflow-x-clip, not overflow-hidden: a
// hidden overflow on an ancestor becomes the box sticky children stick to, and the pinned stages (the concept moment, the phone)
// would scroll away.
// MotionConfig carries the visitor's reduced-motion setting into the motion/react animations too (the hover
// icons, the arrows), which the global CSS reset can't reach.
export const Home = () => (
  <MotionConfig reducedMotion="user">
    <div className="min-h-[calc(100vh-4rem)] overflow-x-clip bg-background text-foreground">
      <Seo />

      {/* Hero — the "living program monitor": the product previewing itself, with a scrubbable film. */}
      <CinematicHero />

      {/* Straight to the point: what it is (the hero), the whole idea in one scrubbed gesture (the template engine's
          concept moment), then what people build with it. The other pillars follow, each kept to its one proof:
          determinism with its digests, agents with the template-to-render composite, and where it runs with the
          film. The longer tours they used to carry live on /showcase and in the docs. */}
      <TemplateEngineSection />
      <UseCasesSection />
      <DeterminismSection />

      <AgentsSection>
        <TemplateComposite />
      </AgentsSection>

      <WhereSection>
        {/* The render track: scrolling is the render, Clappy runs the loader's lane into the finished render. */}
        <RenderTrack />

        <FilmSection />
        <MobileDeepDive />
      </WhereSection>

      <FaqSection />
    </div>
  </MotionConfig>
);
