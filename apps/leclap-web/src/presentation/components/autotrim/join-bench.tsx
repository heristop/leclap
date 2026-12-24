import { useEffect, useSyncExternalStore, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { readSound, setSoundEnabled, subscribeSound } from '@/lib/landing-sound';
import { Loader2, Play, Square } from '@/presentation/components/icons';
import { AUTOTRIM_JOINS_URL, AUTOTRIM_TAKE } from './autotrim-take';
import { joinOutput } from './join-output';
import { createJoinPlayer, type JoinSide, type JoinState } from './join-player';
import { levelPath, trimmedTime } from './take.logic';

const { cuts, joins, levels, rate } = AUTOTRIM_TAKE;
const SIDES = ['before', 'after'] as const;

// Nothing is fetched or created here: the player loads its sound on the first press.
const player = createJoinPlayer(joinOutput(AUTOTRIM_JOINS_URL, joins));

/** One sound at a time on the page: a join mutes the film, and turning the film's sound on stops the join. */
const useJoinState = (): JoinState => {
  useEffect(() => {
    const unsubscribe = subscribeSound(() => {
      if (readSound().enabled) player.stop();
    });

    return () => {
      unsubscribe();
      player.stop();
    };
  }, []);

  return useSyncExternalStore(player.subscribe, player.read, player.read);
};

/** Which status this side of this cut is in, if it is the one the player is on. */
const statusOf = (state: JoinState, cut: number, side: JoinSide) =>
  'cut' in state && state.cut === cut && state.side === side ? state.status : 'idle';

const LANE_ICONS = { idle: Play, playing: Square, loading: Loader2, error: Play };

interface LaneProps {
  cut: number;
  side: JoinSide;
  status: JoinState['status'];
}

/** One side of a join, close up: both sides share a scale, so the shorter one is the time saved. */
const Lane = ({ cut, side, status }: LaneProps) => {
  const { t, i18n } = useTranslation('showcase', { keyPrefix: 'autotrimPage.strip' });
  const join = joins[cut];
  const { from } = join;
  const { duration } = join[side];
  const start = side === 'before' ? from : trimmedTime(from, cuts);
  const seam = cuts[cut].from - from;
  const saved = cuts[cut].to - cuts[cut].from;
  const seconds = new Intl.NumberFormat(i18n.resolvedLanguage, {
    style: 'unit',
    unit: 'second',
    maximumFractionDigits: 2,
  });
  const share = (time: number) => `${(time / duration) * 100}%`;
  const Icon = LANE_ICONS[status];

  return (
    <button
      type="button"
      aria-label={t(side === 'before' ? 'playBefore' : 'playAfter', { index: cut + 1 })}
      aria-pressed={status === 'playing'}
      aria-busy={status === 'loading'}
      onClick={() => {
        setSoundEnabled(false);
        player.press(cut, side);
      }}
      className={cn(
        'grid w-full cursor-pointer gap-x-5 gap-y-2 rounded-xl p-3 text-left transition-colors duration-200 hover:bg-player-fg/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center',
        status === 'playing' ? 'bg-player-fg/10' : 'bg-player-fg/5'
      )}
    >
      <span className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-player-fg text-player-ink">
          <Icon aria-hidden="true" className={cn('size-4', status === 'loading' && 'motion-safe:animate-spin')} />
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold sm:flex-col">
          {t(side)}
          {side === 'after' && (
            <span className="font-normal tabular-nums text-brand-300">{seconds.format(-saved)}</span>
          )}
        </span>
      </span>
      <span className="block h-16">
        <span
          className="relative block h-full overflow-hidden"
          style={{ width: `${(duration / join.before.duration) * 100}%` }}
        >
          <svg
            aria-hidden="true"
            viewBox={`${start} 0 ${duration} 100`}
            preserveAspectRatio="none"
            className="size-full text-player-fg/60"
          >
            <path d={levelPath(levels[side], rate, start, start + duration)} fill="currentColor" />
            {side === 'before' && (
              <>
                <rect x={cuts[cut].from} y={0} width={saved} height={100} className="fill-player-ink" />
                <rect x={cuts[cut].from} y={0} width={saved} height={100} className="fill-secondary-500/25" />
                <path d={levelPath(levels.before, rate, cuts[cut].from, cuts[cut].to)} className="fill-secondary-400" />
              </>
            )}
          </svg>
          {side === 'after' && (
            <span className="absolute inset-y-0 w-0.5 rounded-full bg-brand-300" style={{ left: share(seam) }} />
          )}
          {status === 'playing' && (
            <span className="join-playhead" style={{ '--clip': `${duration}s` } as CSSProperties} />
          )}
        </span>
      </span>
    </button>
  );
};

/** The take's cuts, each to be picked and heard: as filmed, then autotrimmed, or either side alone. */
export const JoinBench = ({ selected, onSelect }: { selected: number; onSelect: (cut: number) => void }) => {
  const { t, i18n } = useTranslation('showcase', { keyPrefix: 'autotrimPage.strip' });
  const state = useJoinState();
  const failed = state.status === 'error';
  const seconds = new Intl.NumberFormat(i18n.resolvedLanguage, {
    style: 'unit',
    unit: 'second',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  const compare = (cut: number) => {
    onSelect(cut);
    setSoundEnabled(false);
    player.compare(cut);
  };

  return (
    <div className="mt-6 border-t border-player-fg/10 pt-5">
      <p
        role="status"
        className={cn(
          'flex min-h-12 items-end text-base leading-6 sm:min-h-6',
          failed ? 'text-secondary-300' : 'text-player-fg/80'
        )}
      >
        {t(failed ? 'error' : 'hint')}
      </p>
      <ul className="mt-3 grid grid-cols-4 gap-2">
        {cuts.map(({ word, from }, cut) => (
          <li key={from}>
            <button
              type="button"
              aria-pressed={selected === cut}
              aria-label={t('cut', { index: cut + 1, count: cuts.length, word, time: seconds.format(from) })}
              onClick={() => {
                compare(cut);
              }}
              className={cn(
                'flex min-h-14 w-full cursor-pointer flex-col items-center justify-center rounded-xl leading-tight ring-1 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300 sm:min-h-12 sm:flex-row sm:gap-2',
                selected === cut
                  ? 'bg-secondary-500/20 ring-secondary-400'
                  : 'ring-player-fg/15 hover:bg-player-fg/10 hover:ring-player-fg/30'
              )}
            >
              <span lang="en" className="font-semibold text-secondary-300">
                {word}
              </span>
              <span className="text-sm tabular-nums text-player-fg/75">{seconds.format(from)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-2">
        {SIDES.map((side) => (
          <Lane key={side} cut={selected} side={side} status={statusOf(state, selected, side)} />
        ))}
      </div>
    </div>
  );
};
