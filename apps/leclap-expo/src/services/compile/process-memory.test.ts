declare const jest: { fn(impl?: () => Promise<number | null>): () => Promise<number | null> };

import { parseProcStatus, trackPeak } from './process-memory';

const STATUS = `Name:\tcom.heristop.leclap
VmPeak:\t 9000000 kB
VmHWM:\t  812340 kB
VmRSS:\t  700100 kB
Threads:\t80
`;

describe('parseProcStatus', () => {
  it('reads the resident set and its high-water mark in kB', () => {
    expect(parseProcStatus(STATUS)).toEqual({ rssKb: 700100, hwmKb: 812340 });
  });

  it('is null when the file has neither, as on a platform without /proc', () => {
    expect(parseProcStatus('')).toBeNull();
    expect(parseProcStatus('Name:\tapp\n')).toBeNull();
  });

  it('keeps the field it can read', () => {
    expect(parseProcStatus('VmRSS:\t 100 kB\n')).toEqual({ rssKb: 100, hwmKb: null });
  });
});

describe('trackPeak', () => {
  function harness(values: Array<number | null>) {
    let tick: () => void = () => {};
    let cancelled = false;
    const read = jest.fn(async () => values.shift() ?? null);
    const schedule = (fn: () => void) => {
      tick = fn;

      return () => {
        cancelled = true;
      };
    };

    return { read, schedule, fire: () => tick(), isCancelled: () => cancelled };
  }

  it('keeps the highest reading seen between start and stop', async () => {
    const h = harness([100, 900, 300, 200]);
    const tracker = trackPeak(h.read, h.schedule);

    await Promise.resolve();
    h.fire();
    await Promise.resolve();
    h.fire();
    await Promise.resolve();

    expect(await tracker.stop()).toBe(900);
    expect(h.isCancelled()).toBe(true);
  });

  it('is null when nothing could be read', async () => {
    const h = harness([null, null]);
    const tracker = trackPeak(h.read, h.schedule);

    expect(await tracker.stop()).toBeNull();
  });

  it('takes a last reading on stop, so a render shorter than one tick is still measured', async () => {
    const h = harness([500]);
    const tracker = trackPeak(h.read, h.schedule);

    expect(await tracker.stop()).toBe(500);
  });
});
