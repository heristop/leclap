import { useTranslation } from 'react-i18next';
import { FilmPlayer } from '@/presentation/components/home/film-player';
import type { AutotrimDemo } from './autotrim-demo';

const LINK =
  'rounded underline decoration-foreground/25 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/**
 * The before-and-after film, played on request: nothing streams until the visitor presses play, since the point is
 * to hear the cuts and the browser would start it muted. That press plays it aloud. Under it, what its licence asks for: the clip's title,
 * author, licence and the changes made, then a line saying nobody on screen endorses LeClap.
 */
export const AutotrimDemoPlayer = ({ demo }: { demo: AutotrimDemo }) => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.demo' });
  const { t: home } = useTranslation('home');

  return (
    <div className="mx-auto w-full max-w-5xl">
      <FilmPlayer
        film={{ mp4: demo.mp4, poster: demo.poster }}
        playback="requested"
        audible
        title={t('name')}
        labels={{ play: home('film.play'), pause: home('film.pause') }}
      />
      <div className="mx-auto mt-6 max-w-2xl text-center text-sm leading-relaxed text-muted-foreground text-pretty">
        <ul className="space-y-1">
          {demo.credits.map((credit) => (
            <li key={credit.url}>
              <span className="font-medium text-foreground">{t('credits')}</span>{' '}
              <a href={credit.url} className={LINK}>
                {credit.title}
              </a>{' '}
              · {credit.author} ·{' '}
              <a href={credit.licenseUrl} rel="license" className={LINK}>
                {credit.license}
              </a>{' '}
              · Wikimedia Commons
            </li>
          ))}
        </ul>
        <p className="mt-1">{t('changes')}</p>
        <p className="mt-1">{t('disclaimer')}</p>
      </div>
    </div>
  );
};
