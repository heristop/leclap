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
        <>
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              {t('agents.chainLabel')}
            </p>
            {/* The order is the information: an agent learns the engine, then the schema, validates, renders. On a
              phone the loop stacks and its arrows turn down. */}
            <ol className="mt-5 flex flex-col items-center gap-1 sm:flex-row sm:flex-wrap sm:justify-center sm:gap-x-1 sm:gap-y-3">
              {CHAIN.map((tool, index) => (
                <li key={tool} className="flex flex-col items-center gap-1 sm:flex-row">
                  {index > 0 && (
                    <ChevronRight aria-hidden="true" className="size-4 rotate-90 text-muted-foreground sm:rotate-0" />
                  )}
                  <code className="inline-flex items-center gap-2.5 rounded-lg bg-player-ink py-1.5 pr-3 pl-2.5 font-mono text-[0.8125rem] text-brand-200 shadow-sm shadow-brand-900/10 ring-1 ring-foreground/10">
                    <span aria-hidden="true" className="text-xs tabular-nums text-player-fg/45">
                      {index + 1}
                    </span>
                    {tool}
                  </code>
                </li>
              ))}
            </ol>
          </div>
          {/* What the loop produces: the template an agent writes, beside the video LeClap renders from it. */}
          <div className="mt-20 sm:mt-24">{children}</div>
        </>
      }
    />
  );
};
