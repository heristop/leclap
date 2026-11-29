import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '@/presentation/components/ui';
import { PillarSection } from './pillar-section';

const RUNTIMES = ['node', 'browser', 'device', 'cli'] as const;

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
            {RUNTIMES.map((id) => (
              <li key={id} className="border-t border-divider pt-6">
                <h3 className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em]">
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
