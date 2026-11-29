import { useTranslation } from 'react-i18next';
import { FAQ_IDS } from '@/config/faq';
import { Reveal } from '@/presentation/components/ui';
import { SectionHeading } from './section-heading';

// Every answer is visible, not folded away: the same text is the FAQPage structured data, and a crawler
// should find it in the markup the visitor reads.
export const FaqSection = () => {
  const { t } = useTranslation('home');

  return (
    <section id="faq" className="scroll-mt-20 bg-background py-24 text-foreground sm:py-32">
      <SectionHeading eyebrow={t('faq.eyebrow')} title={t('faq.title')} subtitle={t('faq.subtitle')} />
      <Reveal className="mx-auto mt-12 w-full max-w-3xl px-4 ease-[var(--ease-out-expo)] sm:mt-16 sm:px-6">
        <dl className="grid gap-8">
          {FAQ_IDS.map((id) => (
            <div key={id} className="border-t border-divider pt-6">
              <dt>
                <h3 className="font-display text-xl font-bold leading-tight">{t(`faq.items.${id}.q`)}</h3>
              </dt>
              <dd className="mt-2 leading-relaxed text-gray-400 text-pretty">{t(`faq.items.${id}.a`)}</dd>
            </div>
          ))}
        </dl>
      </Reveal>
    </section>
  );
};
