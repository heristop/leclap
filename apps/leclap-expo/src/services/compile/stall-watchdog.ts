// A render that stops making progress (an ffmpeg graph thrashing the phone's memory, an encoder wedged) never
// returns an error, so the 1080p fallback would never run. The watchdog calls `onStall` once when the progress ratio
// has not advanced for `ms`. It arms only after a first tick above 0 has been seen: progress comes from ffmpeg's
// `-progress` file, and a device where that signal never arrives has shown no evidence of a stall, only a bar that
// does not move, so it must never cancel a healthy render.

export interface StallWatchdog {
  /** A progress report: arms the clock on the first ratio above 0, re-arms it when the ratio moves forward. */
  touch: (ratio: number) => void;
  /** Stops watching (call when the attempt ends). */
  stop: () => void;
  /** True once the clock ran out. */
  readonly stalled: boolean;
}

export function watchForStall(ms: number, onStall: () => void): StallWatchdog {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let furthest = 0;
  let stalled = false;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      onStall();
    }, ms);
  };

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
