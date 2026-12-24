import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import type { AutotrimCredit } from './autotrim-demo';

const LINK =
  'rounded underline decoration-current/30 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/** Whose footage it is, as CC BY asks: title, author, licence and source. */
export const ClipCredits = ({ credits }: { credits: readonly AutotrimCredit[] }) => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.demo' });

  return (
    <ul className="space-y-1">
      {credits.map((credit) => (
        <li key={credit.name}>
          <span className="font-medium">{t('credits')}</span>{' '}
          {t('interview', { name: credit.name, author: credit.author })} ·{' '}
          <a href={credit.licenseUrl} rel="license" className={LINK}>
            {credit.license}
          </a>
          {credit.sources.map((source) => (
            <Fragment key={source.url}>
              {' '}
              ·{' '}
              <a href={source.url} className={LINK}>
                {source.name}
              </a>
            </Fragment>
          ))}
        </li>
      ))}
    </ul>
  );
};
