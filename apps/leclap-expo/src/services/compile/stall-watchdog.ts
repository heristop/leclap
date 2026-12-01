// A render that stops making progress (an ffmpeg graph thrashing the phone's memory, an encoder wedged) never
// returns an error, so the 1080p fallback would never run. The watchdog calls `onStall` once when the progress ratio
// has not advanced for `ms`: the service cancels the engine and falls back. Staging reports a ratio of 0 first, so
// the clock starts when the compile does.

export interface StallWatchdog {
  /** A progress report: re-arms the clock when the ratio moved forward. */
  touch: (ratio: number) => void;
  /** Stops watching (call when the attempt ends). */
  stop: () => void;
  /** True once the clock ran out. */
  readonly stalled: boolean;
}

export function watchForStall(ms: number, onStall: () => void): StallWatchdog {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let furthest = -1;
  let stalled = false;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      onStall();
    }, ms);
  };

  arm();

  return {
    touch: (ratio) => {
      if (stalled || ratio <= furthest) return;

      furthest = ratio;
      arm();
    },
    stop: () => {
      clearTimeout(timer);
    },
    get stalled() {
      return stalled;
    },
  };
}
