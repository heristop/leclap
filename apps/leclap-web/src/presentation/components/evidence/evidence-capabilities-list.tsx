import { useTranslation } from 'react-i18next';
import { Settle } from '@/presentation/components/home/settle';
import { EVIDENCE_CAPABILITIES } from './evidence-capabilities';

/**
 * What the cursor and the sound add to a clip, as two short groups of plain statements: titled rows under a hairline,
 * no cards. Each group is a labelled list; the groups settle in one after the other and stand finished at rest.
 */
export const EvidenceCapabilities = () => {
  const { t } = useTranslation('showcase', { keyPrefix: 'evidencePage.capabilities.groups' });

  return (
    <div className="mx-auto grid max-w-5xl gap-14 sm:gap-16">
      {EVIDENCE_CAPABILITIES.map(({ id, items }, groupIndex) => (
        <Settle key={id} step={groupIndex}>
          <section aria-labelledby={`evidence-capabilities-${id}`}>
            <h3
              id={`evidence-capabilities-${id}`}
              className="font-display text-xl font-bold uppercase leading-tight tracking-[0.02em]"
            >
              {t(`${id}.title`)}
            </h3>
            <ul className="mt-6 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {items.map(({ id: itemId, code }) => (
                <li key={itemId} className="border-t border-border pt-4">
                  <h4 className="text-base font-semibold leading-snug text-balance">
                    {t(`${id}.items.${itemId}.title`)}
                  </h4>
                  <p className="mt-2 text-base leading-relaxed text-muted-foreground text-pretty">
                    {t(`${id}.items.${itemId}.body`)}
                  </p>
                  {code && (
                    <code className="mt-3 block max-w-full overflow-x-auto font-mono text-[0.8125rem] leading-5 text-brand-700 dark:text-brand-300">
                      {code}
                    </code>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </Settle>
      ))}
    </div>
  );
};
