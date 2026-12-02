import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Cpu, Globe, MonitorSmartphone } from '@/presentation/components/icons';
import { PillarSection } from './pillar-section';
import { RuntimeTrack } from './render-track';
import { Settle } from './settle';

// The three runtimes, in the order the page reaches them: the terminal is the quick start's, right above,
// and the phone is the deep dive right below, so the lane ends where the next section begins.
const RUNTIMES = [
  { id: 'node', Icon: Cpu },
  { id: 'browser', Icon: Globe },
  { id: 'device', Icon: MonitorSmartphone },
] as const;

export const WhereSection = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="runs-where-you-do"
      title={t('where.title')}
      subtitle={t('where.subtitle')}
      intro={
        <Settle>
          {/* One lane over the three: scrolling carries the template from Node.js to the browser to the phone. */}
          <RuntimeTrack
            runtimes={RUNTIMES.map(({ id, Icon }) => ({
              id,
              Icon,
              title: t(`where.items.${id}.title`),
              body: t(`where.items.${id}.body`),
            }))}
          />
        </Settle>
      }
    >
      {children}
    </PillarSection>
  );
};
