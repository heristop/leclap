import { benchMatrix, type BenchCase, type BenchCaseResult } from './resolution-bench';
import { describeResume, resumeState, runBench, type BenchDeps, type BenchState } from './resolution-bench-runner';

declare const jest: { mock(moduleName: string, factory: () => unknown): void; fn(): unknown };

// resolution-bench reads the native smoke template, which imports the compile service and the native module.
jest.mock('./compileOnDevice', () => ({ compileOnDevice: jest.fn() }));
jest.mock('@/modules/leclap-ffmpeg', () => ({ probe: jest.fn() }));

const CASES = benchMatrix('android').filter((c) => c.encoder === 'openh264');

const PROBE_OUTPUT = (c: BenchCase) =>
  JSON.stringify({
    streams: [
      { codec_type: 'video', codec_name: 'h264', level: 51, width: c.width, height: c.height, r_frame_rate: '30/1' },
    ],
    format: { duration: '5.0' },
  });

function deps(overrides: Partial<BenchDeps> = {}): BenchDeps & { saved: BenchState[]; order: string[] } {
  const saved: BenchState[] = [];
  const order: string[] = [];
  let clock = 0;

  return {
    saved,
    order,
    render: async (c) => {
      order.push(c.id);
      clock += 2000;

      return { success: true, outputUri: `file:///out/${c.id}.mp4` };
    },
    probe: async (uri) => {
      const c = CASES.find((candidate) => uri.includes(candidate.id))!;

      return { code: 0, output: PROBE_OUTPUT(c) };
    },
    fileSize: async () => 1234,
    now: () => clock,
    readMemory: async () => ({ rssKb: 400, hwmKb: 800 }),
    trackPeak: () => ({ stop: async () => 650 }),
    save: async (state) => {
      saved.push(JSON.parse(JSON.stringify(state)));
    },
    discard: async () => {},
    ...overrides,
  };
}

const fresh = (): BenchState => ({ startedAt: '2026-12-01T10:00:00.000Z', results: [], running: null });

describe('runBench', () => {
  it('runs the cases one after another and measures each', async () => {
    const d = deps();
    const results = await runBench({ cases: CASES, deps: d, state: fresh() });

    expect(d.order).toEqual(CASES.map((c) => c.id));
    expect(results).toHaveLength(4);
    expect(results[2]).toMatchObject({
      id: 'openh264-2160p-landscape',
      outcome: 'ok',
      renderMs: 2000,
      outputBytes: 1234,
      dimensionsMatch: true,
      probe: { level: '5.1', width: 3840, height: 2160 },
      memory: { source: 'proc-status', rssBeforeKb: 400, peakRssKb: 650, rssAfterKb: 400, processPeakKb: 800 },
    });
  });

  it('records the exact engine error and its kind when a render fails, and goes on', async () => {
    const message = 'rc=-22\nUnsupported level 5.1 for frame size 3840x2160';
    const d = deps({
      render: async (c) =>
        c.resolution === '2160p'
          ? { success: false, error: message }
          : { success: true, outputUri: `file:///out/${c.id}.mp4` },
    });
    const results = await runBench({ cases: CASES, deps: d, state: fresh() });

    expect(results.map((r) => r.outcome)).toEqual(['ok', 'ok', 'error', 'error']);
    expect(results[2]).toMatchObject({
      error: message,
      errorKind: 'level_or_size_limit',
      probe: null,
      outputBytes: null,
    });
  });

  it('records a throwing render as an error rather than stopping the bench', async () => {
    const d = deps({
      render: async () => {
        throw new Error('native module exploded');
      },
    });
    const results = await runBench({ cases: CASES, deps: d, state: fresh() });

    expect(results).toHaveLength(4);
    expect(results[0]).toMatchObject({ outcome: 'error', error: 'native module exploded' });
  });

  it('flags an output of the wrong size', async () => {
    const d = deps({
      probe: async () => ({
        code: 0,
        output: JSON.stringify({ streams: [{ codec_type: 'video', width: 1280, height: 720 }] }),
      }),
    });
    const results = await runBench({ cases: CASES, deps: d, state: fresh() });

    expect(results[0]).toMatchObject({ outcome: 'ok', dimensionsMatch: false });
  });

  it('keeps a render that succeeded when only its probe fails', async () => {
    const d = deps({ probe: async () => ({ code: 1, output: 'moov atom not found' }) });
    const results = await runBench({ cases: CASES, deps: d, state: fresh() });

    expect(results[0]).toMatchObject({
      outcome: 'ok',
      probe: null,
      probeError: 'moov atom not found',
      dimensionsMatch: null,
    });
  });

  it('marks memory unavailable when the platform reads nothing', async () => {
    const d = deps({ readMemory: async () => null, trackPeak: () => ({ stop: async () => null }) });
    const results = await runBench({ cases: CASES, deps: d, state: fresh() });

    expect(results[0].memory).toEqual({
      source: 'unavailable',
      rssBeforeKb: null,
      peakRssKb: null,
      rssAfterKb: null,
      processPeakKb: null,
    });
  });

  it('saves a running marker before each render, so an app kill leaves a trace, then the result after', async () => {
    const d = deps();

    await runBench({ cases: CASES, deps: d, state: fresh() });

    expect(d.saved[0]).toMatchObject({ running: CASES[0].id, results: [] });
    expect(d.saved[1]).toMatchObject({ running: null });
    expect(d.saved[1].results.map((r: BenchCaseResult) => r.id)).toEqual([CASES[0].id]);
    expect(d.saved.at(-1)?.results).toHaveLength(4);
  });

  it('skips cases already measured, and reports progress for the rest', async () => {
    const d = deps();
    const done = await runBench({ cases: CASES.slice(0, 2), deps: deps(), state: fresh() });
    const progress: string[] = [];

    await runBench({
      cases: CASES,
      deps: d,
      state: { ...fresh(), results: done },
      onProgress: (p) => progress.push(`${p.index + 1}/${p.total} ${p.phase} ${p.case.id}`),
    });

    expect(d.order).toEqual([CASES[2].id, CASES[3].id]);
    expect(progress).toEqual([
      '3/4 running openh264-2160p-landscape',
      '3/4 done openh264-2160p-landscape',
      '4/4 running openh264-2160p-portrait',
      '4/4 done openh264-2160p-portrait',
    ]);
  });

  it('deletes each output once measured, since a 2160p file is large', async () => {
    const discarded: string[] = [];
    const d = deps({
      discard: async (uri) => {
        discarded.push(uri);
      },
    });

    await runBench({ cases: CASES, deps: d, state: fresh() });

    expect(discarded).toHaveLength(4);
  });
});

describe('resumeState', () => {
  it('turns a case left running by a dead app into a crashed result', () => {
    const state = { startedAt: 'x', results: [], running: 'openh264-2160p-landscape' };
    const resumed = resumeState(state, CASES);

    expect(resumed.running).toBeNull();
    expect(resumed.results).toHaveLength(1);
    expect(resumed.results[0]).toMatchObject({
      id: 'openh264-2160p-landscape',
      outcome: 'crashed',
      expectedWidth: 3840,
      renderMs: null,
      probe: null,
    });
  });

  it('leaves a clean state alone, and ignores a marker for a case that is not in the matrix', () => {
    const clean = fresh();

    expect(resumeState(clean, CASES)).toEqual(clean);
    expect(resumeState({ ...clean, running: 'gone' }, CASES).results).toEqual([]);
  });
});

describe('describeResume', () => {
  it('names the case a dead app left running', () => {
    expect(describeResume({ ...fresh(), running: 'openh264-2160p-landscape' }, 4)).toContain(
      'openh264-2160p-landscape'
    );
  });

  it('counts the cases already measured', () => {
    const results = [{ id: 'a' }, { id: 'b' }] as BenchCaseResult[];

    expect(describeResume({ ...fresh(), results }, 4)).toBe('2/4 cases already measured. Start continues.');
  });

  it('has nothing to say about a fresh state', () => {
    expect(describeResume(fresh(), 4)).toBeNull();
  });
});
