import { useTranslation } from 'react-i18next';
import { ArrowRight } from '@/presentation/components/icons';
import { Button, Reveal } from '@/presentation/components/ui';
import { CodeBlock } from './code-block';
import { PillarSection } from './pillar-section';

// An excerpt of examples/motion-design/type-impact (the sample published at /showcase/type-impact): its
// first section with its first animated title, trimmed to what fits beside the render. It is real
// descriptor JSON, not pseudo-code: the same keys the schema at /doc/schema lists.
const TEMPLATE_EXCERPT = `{
  "meta": { "name": "Type impact" },
  "global": { "orientation": "landscape", "fps": 30 },
  "sections": [
    {
      "name": "impact",
      "type": "color_background",
      "options": { "backgroundColor": "#141416", "duration": 3.2 },
      "filters": [
        {
          "type": "drawtext",
          "values": {
            "text": { "en": "MOVE" },
            "fontfile": "BebasNeue.ttf",
            "fontsize": 250,
            "fontcolor": "#F5F3F7",
            "x": 72,
            "y": 146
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

export const TemplateEngineSection = () => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="template-engine"
      eyebrow={t('engine.eyebrow')}
      title={t('engine.title')}
      subtitle={t('engine.subtitle')}
      intro={
        <Reveal className="ease-[var(--ease-out-expo)]">
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <CodeBlock label={t('engine.snippetLabel')} ariaLabel={t('engine.snippetAria')} code={TEMPLATE_EXCERPT} />
            <figure className="min-w-0">
              {/* Preloaded on demand only: the landing's films stream near the viewport, and this clip is a
                    still poster until a visitor presses play. */}
              <video
                controls
                muted
                loop
                playsInline
                preload="none"
                poster="/videos/showcase/type-impact.webp"
                aria-label={t('engine.videoAria')}
                className="aspect-video w-full rounded-xl border border-divider bg-black"
              >
                <source src="/videos/showcase/type-impact.mp4" type="video/mp4" />
              </video>
              <figcaption className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {t('engine.caption')}
              </figcaption>
            </figure>
          </div>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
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
      }
    />
  );
};
