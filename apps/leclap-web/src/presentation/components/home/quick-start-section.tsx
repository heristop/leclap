import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';
import { QuickStart } from '@/presentation/components/doc/quick-start';
import { PillarSection } from './pillar-section';
import { Settle } from './settle';

/**
 * The human path, right after the agents' one: the CLI's three commands in one terminal, the visitor's package
 * manager picked in its title bar, ending on the line the last one prints. The commands are what you type, so they stay in English in every language;
 * the step names and the section around them are translated.
 */
export const QuickStartSection = () => {
  const { t } = useTranslation('home', { keyPrefix: 'quickStart' });

  return (
    <PillarSection
      id="quick-start"
      title={t('title')}
      subtitle={t('subtitle')}
      intro={
        <Settle className="mx-auto max-w-2xl text-center">
          <QuickStart outcome />
          <Button asChild variant="link" className="group mt-6 gap-1 px-3 [&_svg]:size-4">
            <Link to="/doc/cli">
              {t('docsLink')}
              <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
            </Link>
          </Button>
        </Settle>
      }
    />
  );
};
