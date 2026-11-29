import { useTranslation } from 'react-i18next';
import { FAQ_IDS } from '@/config/faq';
import { Plus } from '@/presentation/components/icons';
import { Reveal } from '@/presentation/components/ui';
import { SectionHeading } from './section-heading';

// Each question is a native disclosure: keyboard and screen readers get it for free, and a folded answer stays in
// the markup, so a crawler reads the same text the FAQPage structured data publishes. The first one opens on
// arrival, so the section never looks empty.
export const FaqSection = () => {
  const { t } = useTranslation('home');

  return (
    <section id="faq" className="scroll-mt-20 bg-background pt-28 pb-24 text-foreground sm:pt-40 sm:pb-32">
      <SectionHeading eyebrow={t('faq.eyebrow')} title={t('faq.title')} subtitle={t('faq.subtitle')} />
      <Reveal className="mx-auto mt-12 w-full max-w-3xl px-4 ease-[var(--ease-out-expo)] sm:mt-16 sm:px-6">
        <div className="border-b border-divider">
          {FAQ_IDS.map((id, index) => (
            <details key={id} open={index === 0} className="group border-t border-divider">
              <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-6 py-5 transition-colors hover:text-brand-700 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary dark:hover:text-brand-300 [&::-webkit-details-marker]:hidden">
                <h3 className="font-display text-xl font-bold leading-tight text-balance">{t(`faq.items.${id}.q`)}</h3>
                <span
                  aria-hidden="true"
                  className="grid size-9 shrink-0 place-items-center rounded-full text-brand-700 ring-1 ring-divider transition-[transform,background-color] duration-300 ease-[var(--ease-out-expo)] group-open:rotate-45 group-open:bg-brand-500/10 dark:text-brand-300"
                >
                  <Plus className="size-4" />
                </span>
              </summary>
              <p className="max-w-2xl pr-12 pb-7 leading-relaxed text-gray-400 text-pretty">{t(`faq.items.${id}.a`)}</p>
            </details>
          ))}
        </div>
      </Reveal>
    </section>
  );
};
