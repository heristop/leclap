import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ChevronLeft, ChevronRight, Gauge, Volume2, VolumeX } from '@/presentation/components/icons';
import { cn } from '@/lib/utils';
import { formatClock, formatRate, type KeyFeedback } from './player.logic';
import type { SaidFeedback } from './use-player-chrome';

// What a shortcut did, said back over the picture: a small glass chip, high in the frame and clear of the controls
// and the centre button, that rises in, holds for a moment and fades. The same words go to a screen reader through
// a polite live region that is always in the page, so it announces each change. Under reduced motion the chip
// simply appears and disappears.

interface Said {
  icon: ReactNode;
  /** What the chip reads: short, in figures. */
  shown: string;
  /** What a screen reader hears: a sentence. */
  spoken: string;
  /** A volume's level, drawn as a meter beside the figure. */
  meter?: number;
}

const percent = (level: number): number => Math.round(level * 100);

function said(value: KeyFeedback, t: TFunction<'player'>): Said {
  switch (value.kind) {
    case 'seek': {
      const seconds = Math.abs(value.seconds);
      const forward = value.seconds > 0;

      return {
        icon: forward ? <ChevronRight aria-hidden="true" /> : <ChevronLeft aria-hidden="true" />,
        shown: `${forward ? '+' : '−'}${seconds} s`,
        spoken: t(forward ? 'seekForward' : 'seekBack', { seconds }),
      };
    }
    case 'jump': {
      const time = formatClock(value.time);

      return { icon: null, shown: time, spoken: time };
    }
    case 'volume': {
      const muted = value.level === 0;

      return {
        icon: muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />,
        shown: muted ? t('muted') : `${percent(value.level)}%`,
        spoken: muted ? t('muted') : t('volumeLevel', { percent: percent(value.level) }),
        meter: value.level,
      };
    }
    default: {
      return {
        icon: <Gauge aria-hidden="true" />,
        shown: formatRate(value.rate),
        spoken: t('speedValue', { rate: formatRate(value.rate) }),
      };
    }
  }
}

function Meter({ level }: { level: number }) {
  return (
    <span className="relative block h-1 w-14 overflow-hidden rounded-full bg-player-fg/20">
      <span
        className="brand-gradient absolute inset-y-0 left-0 rounded-full transition-[width] duration-150 ease-[var(--ease-out-expo)]"
        style={{ width: `${percent(level)}%` }}
      />
    </span>
  );
}

export function PlayerFeedback({ feedback }: { feedback: SaidFeedback | null }) {
  const { t } = useTranslation('player');
  const words = feedback ? said(feedback.value, t) : null;
  const shown = feedback?.shown === true;

  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {words?.spoken}
      </span>
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-x-0 top-[18%] z-20 flex justify-center transition-[opacity,transform] ease-[var(--ease-out-expo)]',
          shown ? 'translate-y-0 opacity-100 duration-150' : '-translate-y-1 opacity-0 duration-300'
        )}
      >
        {words && (
          <span className="flex min-h-9 items-center gap-2 rounded-full bg-player-ink/70 px-3.5 py-1.5 text-sm font-semibold tabular-nums tracking-[0.01em] text-player-fg ring-1 ring-player-fg/15 backdrop-blur-md [&_svg]:size-4 [&_svg]:text-brand-200">
            {words.icon}
            {words.meter !== undefined && words.meter > 0 && <Meter level={words.meter} />}
            {words.shown}
          </span>
        )}
      </div>
    </>
  );
}
