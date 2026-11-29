import { useTranslation } from 'react-i18next';
import { Code2 } from '@/presentation/components/icons';
import { Reveal } from '@/presentation/components/ui';
import { CodeBlock } from './code-block';
import { PillarSection } from './pillar-section';

const ITEMS = ['manifest', 'verify', 'golden'] as const;

// The two commands from the CLI README: `--manifest` writes <output>.manifest.json next to the video, and
// `verify --rerender` renders the recorded template again and compares every digest.
const COMMANDS = `leclap render template.json --output out.mp4 --manifest
leclap verify out.mp4.manifest.json --rerender`;

export const DeterminismSection = () => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="deterministic"
      eyebrow={t('determinism.eyebrow')}
      title={t('determinism.title')}
      subtitle={t('determinism.subtitle')}
      intro={
        <Reveal className="ease-[var(--ease-out-expo)]">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
            <ul className="grid gap-8">
              {ITEMS.map((id) => (
                <li key={id} className="border-t border-divider pt-6">
                  <h3 className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em]">
                    {t(`determinism.items.${id}.title`)}
                  </h3>
                  <p className="mt-2 max-w-md leading-relaxed text-gray-400 text-pretty">
                    {t(`determinism.items.${id}.body`)}
                  </p>
                </li>
              ))}
            </ul>
            {/* Top-aligned with the first item's title, past its hairline and padding. */}
            <div className="min-w-0 lg:pt-6">
              <CodeBlock
                label="bash"
                language="shell"
                icon={<Code2 />}
                ariaLabel={t('determinism.commandsLabel')}
                code={COMMANDS}
              />
              <p className="mt-5 max-w-lg text-sm leading-relaxed text-muted-foreground">
                {t('determinism.caveat')}{' '}
                <a
                  href="/doc/engine"
                  className="text-brand-700 underline underline-offset-4 hover:text-foreground dark:text-brand-300"
                >
                  {t('determinism.caveatLink')}
                </a>
              </p>
            </div>
          </div>
        </Reveal>
      }
    />
  );
};
