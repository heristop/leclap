import { useTranslation } from 'react-i18next';
import { FAQ_CODE, FAQ_IDS } from '@/config/faq';
import { ClosingBand } from './closing-band';
import { splitCode } from './faq-answer.logic';
import { SectionHeading } from './section-heading';
import { Settle } from './settle';
import './faq.css';

// Each question is a native disclosure: keyboard and screen readers get it for free, and a folded answer stays in
// the markup, so a crawler reads the same text the FAQPage structured data publishes. The first one opens on
// arrival, so the section never looks empty, and the questions share a `name`, so opening one folds the other and
// the list stays a list of questions rather than a wall of answers. An answer unfolds to its own height where the
// browser can animate a disclosure (faq.css); elsewhere it simply opens. The commands and identifiers an answer
// quotes are set as code (FAQ_CODE), cut out of the same string the structured data carries.
// The page then ends on its claim and its two ways in (ClosingBand), not on a list of questions.
export const FaqSection = () => {
  const { t } = useTranslation('home');

  return (
    <>
      <section id="faq" className="scroll-mt-20 bg-background pt-chapter pb-20 text-foreground sm:pb-28">
        <SectionHeading title={t('faq.title')} />
        <Settle className="mx-auto mt-heading-gap w-full max-w-3xl px-4 sm:px-6">
          <div className="border-b border-divider">
            {FAQ_IDS.map((id, index) => (
              <details key={id} name="faq" open={index === 0} className="faq-item border-t border-divider">
                <summary className="faq-summary flex min-h-16 cursor-pointer list-none items-center justify-between gap-6 py-5 transition-colors duration-200 hover:text-brand-700 focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary dark:hover:text-brand-300 [&::-webkit-details-marker]:hidden">
                  <h3 className="font-display text-xl font-bold leading-tight text-balance">
                    {t(`faq.items.${id}.q`)}
                  </h3>
                  <span
                    aria-hidden="true"
                    className="faq-toggle relative grid size-9 shrink-0 place-items-center rounded-full text-brand-700 ring-1 ring-divider dark:text-brand-300"
                  >
                    <span className="faq-bar" />
                    <span className="faq-bar faq-bar-upright" />
                  </span>
                </summary>
                <p className="max-w-[62ch] pb-8 leading-relaxed text-gray-400 text-pretty">
                  {splitCode(t(`faq.items.${id}.a`), FAQ_CODE[id] ?? []).map(({ text, code }, part) =>
                    code ? (
                      <code key={part} className="faq-code">
                        {text}
                      </code>
                    ) : (
                      text
                    )
                  )}
                </p>
              </details>
            ))}
          </div>
        </Settle>
      </section>
      <ClosingBand />
    </>
  );
};
