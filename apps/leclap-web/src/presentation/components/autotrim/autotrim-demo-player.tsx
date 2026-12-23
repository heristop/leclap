import { useTranslation } from 'react-i18next';
import { Clapperboard } from '@/presentation/components/icons';
import { FilmPlayer } from '@/presentation/components/home/film-player';
import { Settle } from '@/presentation/components/home/settle';
import type { AutotrimDemo } from './autotrim-demo';

/**
 * The before-and-after film, played on request: nothing streams until the visitor presses play, since the point is
 * to hear the cuts and the browser would start it muted. Its credits sit under it. Until the film is in the media
 * bundle (`demo` null), a marked 16:9 slot holds its place, the same size, so nothing below moves when it lands.
 */
export const AutotrimDemoPlayer = ({ demo }: { demo: AutotrimDemo | null }) => {
  const { t } = useTranslation('showcase', { keyPrefix: 'autotrimPage.demo' });
  const { t: home } = useTranslation('home');

  if (!demo) {
    return (
      <Settle
        data-demo-pending
        className="mx-auto flex aspect-video w-full max-w-5xl flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-foreground/20 bg-surface-2 px-6 text-center"
      >
        <span className="rounded-full bg-foreground/[0.06] px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {t('placeholder')}
        </span>
        <Clapperboard aria-hidden="true" className="mt-2 size-8 text-brand-700 dark:text-brand-300" />
        <p className="font-display text-xl font-bold uppercase tracking-[0.02em] text-balance">{t('pending')}</p>
        <p className="max-w-md text-base leading-relaxed text-muted-foreground text-pretty">{t('pendingBody')}</p>
      </Settle>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <FilmPlayer
        film={{ mp4: demo.mp4, poster: demo.poster }}
        playback="requested"
        title={t('name')}
        labels={{ play: home('film.play'), pause: home('film.pause') }}
      />
      <div className="mt-5 text-sm leading-relaxed text-muted-foreground">
        <p className="font-medium text-foreground">{t('credits')}</p>
        <ul className="mt-1 space-y-1">
          {demo.credits.map((credit) => (
            <li key={credit.url}>
              <a
                href={credit.url}
                className="rounded underline decoration-foreground/25 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {credit.title}
              </a>{' '}
              · {credit.author} · {credit.license}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
