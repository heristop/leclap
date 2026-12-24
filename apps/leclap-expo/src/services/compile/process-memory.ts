// Process memory for the 4K bench. The FFmpeg engine runs inside the app's own process, so the process's
// resident set (RSS) is the engine's memory plus the app's. Android exposes it in /proc/self/status; iOS
// exposes nothing to JavaScript, so there the reader returns null and the report says "unavailable".

export interface ProcMemory {
  /** VmRSS: the pages resident right now. */
  rssKb: number | null;
  /** VmHWM: the highest VmRSS the kernel has seen for the whole process (never resets between cases). */
  hwmKb: number | null;
}

function field(text: string, name: string): number | null {
  const match = new RegExp(`^${name}:\\s*(\\d+)\\s*kB`, 'm').exec(text);

  return match ? Number(match[1]) : null;
}

/** The two memory fields of a `/proc/self/status` text; null when it has neither. */
export function parseProcStatus(text: string): ProcMemory | null {
  const rssKb = field(text, 'VmRSS');
  const hwmKb = field(text, 'VmHWM');

  return rssKb === null && hwmKb === null ? null : { rssKb, hwmKb };
}

export interface PeakTracker {
  /** Takes one last reading, stops sampling, and returns the highest reading (null if none was possible). */
  stop(): Promise<number | null>;
}

/**
 * Samples `read` on every tick of `schedule` and keeps the highest value. The schedule is injected (a
 * `setInterval` on the device) so the sampling is testable. A peak sampled this way can miss a spike
 * shorter than the interval, which is why the report also carries the kernel's own high-water mark.
 */
export function trackPeak(read: () => Promise<number | null>, schedule: (tick: () => void) => () => void): PeakTracker {
  let peak: number | null = null;
  const pending = new Set<Promise<void>>();

  // A failed read is only a missing sample, so it never rejects.
  const readOnce = async (): Promise<void> => {
    try {
      const value = await read();

      if (value !== null && (peak === null || value > peak)) {
        peak = value;
      }
    } catch {
      // Nothing to keep from this tick.
    }
  };

  const sample = (): Promise<void> => {
    const reading: Promise<void> = readOnce().finally(() => {
      pending.delete(reading);
    });

    pending.add(reading);

    return reading;
  };

  sample().catch(() => null);
  const cancel = schedule(() => {
    sample().catch(() => null);
  });

  return {
    stop: async () => {
      cancel();
      await sample();
      await Promise.all(pending);

      return peak;
    },
  };
}
