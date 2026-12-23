import { useTranslation } from 'react-i18next';
import { FilmPlayer } from '@/presentation/components/home/film-player';
import type { AutotrimDemo } from './autotrim-demo';
import { ClipCredits } from './clip-credits';

/** Played on request and aloud: hearing the cuts is the point. The lines under it are what CC BY asks for. */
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
        <ClipCredits credits={demo.credits} />
        <p className="mt-1">{t('changes')}</p>
        <p className="mt-1">{t('disclaimer')}</p>
      </div>
    </div>
  );
};
