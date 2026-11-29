import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from '@/presentation/components/icons';
import { PillarSection } from './pillar-section';

// The authoring loop, in the order an agent calls the tools (see packages/leclap-mcp/src/tools). Tool names
// are identifiers, so they are never translated.
const CHAIN = ['get_capabilities', 'get_template_schema', 'validate_template', 'compose_video'] as const;

export const AgentsSection = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="agents"
      eyebrow={t('agents.eyebrow')}
      title={t('agents.title')}
      subtitle={t('agents.subtitle')}
      intro={
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            {t('agents.chainLabel')}
          </p>
          <ol className="mt-4 flex flex-wrap items-center justify-center gap-x-1 gap-y-2">
            {CHAIN.map((tool, index) => (
              <li key={tool} className="flex items-center gap-1">
                {index > 0 && <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />}
                <code className="rounded-md border border-divider bg-surface px-2.5 py-1 font-mono text-[0.8125rem]">
                  {tool}
                </code>
              </li>
            ))}
          </ol>
        </div>
      }
    >
      {children}
    </PillarSection>
  );
};
