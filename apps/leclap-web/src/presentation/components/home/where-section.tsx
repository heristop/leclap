import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Code2, Cpu, Globe, MonitorSmartphone } from '@/presentation/components/icons';
import { Reveal } from '@/presentation/components/ui';
import { PillarSection } from './pillar-section';

// The spec-sheet line of the features below: a hairline, the icon, a title and one precise sentence.
const RUNTIMES = [
  { id: 'node', Icon: Cpu },
  { id: 'browser', Icon: Globe },
  { id: 'device', Icon: MonitorSmartphone },
  { id: 'cli', Icon: Code2 },
] as const;

export const WhereSection = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation('home');

  return (
    <PillarSection
      id="runs-where-you-do"
      eyebrow={t('where.eyebrow')}
      title={t('where.title')}
      subtitle={t('where.subtitle')}
      intro={
        <Reveal className="ease-[var(--ease-out-expo)]">
          <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {RUNTIMES.map(({ id, Icon }) => (
              <li key={id} className="border-t border-divider pt-7">
                <Icon aria-hidden="true" className="size-6 text-brand-600 dark:text-brand-300" />
                <h3 className="mt-5 font-display text-xl font-bold uppercase leading-tight tracking-[0.02em]">
                  {t(`where.items.${id}.title`)}
                </h3>
                <p className="mt-2 leading-relaxed text-gray-400 text-pretty">{t(`where.items.${id}.body`)}</p>
              </li>
            ))}
          </ul>
        </Reveal>
      }
    >
      {children}
    </PillarSection>
  );
};
