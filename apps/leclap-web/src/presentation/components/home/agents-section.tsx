import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronRight } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';
import { PillarSection } from './pillar-section';

// The authoring loop, in the order an agent calls the tools (see packages/leclap-mcp/src/tools). Tool names
// are identifiers, so they are never translated.
const CHAIN = ['get_capabilities', 'get_template_schema', 'validate_template', 'compose_video'] as const;

export const AgentsSection = () => {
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
          {/* What the second call returns, for a human to read too. */}
          <Button asChild variant="link" className="group mt-6 gap-1 px-3 [&_svg]:size-4">
            <a href="/doc/schema">
              {t('agents.schemaLink')}
              <ArrowRight className="transition-transform group-hover:translate-x-0.5" />
            </a>
          </Button>
        </div>
      }
    />
  );
};
