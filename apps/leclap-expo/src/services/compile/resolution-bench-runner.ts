import {
  classifyBenchError,
  parseBenchProbe,
  type BenchCase,
  type BenchCaseResult,
  type BenchMemory,
  type BenchProbe,
} from './resolution-bench';
import type { PeakTracker, ProcMemory } from './process-memory';

// Runs the bench matrix one case at a time. Everything platform-bound (the render, ffprobe, the file system,
// memory, the clock) is injected, so the order, the measurements and the crash bookkeeping are unit-tested.

export interface BenchState {
  startedAt: string;
  results: BenchCaseResult[];
  /** The case being rendered right now, saved before it starts: still set on relaunch means the app died. */
  running: string | null;
}

export interface RenderOutcome {
  success: boolean;
  outputUri?: string;
  error?: string;
}

export interface BenchDeps {
  render(benchCase: BenchCase): Promise<RenderOutcome>;
  probe(uri: string): Promise<{ code: number; output: string }>;
  fileSize(uri: string): Promise<number | null>;
  now(): number;
  readMemory(): Promise<ProcMemory | null>;
  trackPeak(): PeakTracker;
  save(state: BenchState): Promise<void>;
  /** Deletes a rendered file: a 2160p output is large and twelve of them would fill a low-end phone. */
  discard(uri: string): Promise<void>;
}

export interface BenchProgress {
  index: number;
  total: number;
  phase: 'running' | 'done';
  case: BenchCase;
  result?: BenchCaseResult;
}

const NO_MEMORY: BenchMemory = {
  source: 'unavailable',
  rssBeforeKb: null,
  peakRssKb: null,
  rssAfterKb: null,
  processPeakKb: null,
};

function emptyResult(benchCase: BenchCase): BenchCaseResult {
  return {
    id: benchCase.id,
    encoder: benchCase.encoder,
    resolution: benchCase.resolution,
    orientation: benchCase.orientation,
    expectedWidth: benchCase.width,
    expectedHeight: benchCase.height,
    outcome: 'error',
    renderMs: null,
    outputBytes: null,
    probe: null,
    dimensionsMatch: null,
    memory: NO_MEMORY,
  };
}

/**
 * The state after an app restart: a case still marked running was killed mid-render, which is itself a
 * result (usually memory), so it is recorded as `crashed` and the run can carry on with the next case.
 */
export function resumeState(state: BenchState, cases: readonly BenchCase[]): BenchState {
  const interrupted = cases.find((c) => c.id === state.running);

  if (!interrupted) return { ...state, running: null };

  return { ...state, running: null, results: [...state.results, { ...emptyResult(interrupted), outcome: 'crashed' }] };
}

function dimensionsMatch(probe: BenchProbe | null, benchCase: BenchCase): boolean | null {
  if (!probe) return null;

  return probe.width === benchCase.width && probe.height === benchCase.height;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function memoryAround(deps: BenchDeps, work: () => Promise<void>): Promise<BenchMemory> {
  const before = await deps.readMemory();
  const tracker = deps.trackPeak();

  await work();

  const peakRssKb = await tracker.stop();
  const after = await deps.readMemory();

  if (!before && !after && peakRssKb === null) return NO_MEMORY;

  return {
    source: 'proc-status',
    rssBeforeKb: before?.rssKb ?? null,
    peakRssKb,
    rssAfterKb: after?.rssKb ?? null,
    processPeakKb: after?.hwmKb ?? null,
  };
}

async function measureOutput(deps: BenchDeps, benchCase: BenchCase, uri: string, result: BenchCaseResult) {
  result.outputBytes = await deps.fileSize(uri);

  const probed = await deps.probe(uri).catch((error: unknown) => ({ code: -1, output: errorText(error) }));
  const probe = probed.code === 0 ? parseBenchProbe(probed.output) : null;

  result.probe = probe;
  result.dimensionsMatch = dimensionsMatch(probe, benchCase);

  if (!probe) result.probeError = probed.output || 'ffprobe returned no video stream';
}

async function runCase(deps: BenchDeps, benchCase: BenchCase): Promise<BenchCaseResult> {
  const result = emptyResult(benchCase);

  result.memory = await memoryAround(deps, async () => {
    const started = deps.now();
    const rendered = await deps
      .render(benchCase)
      .catch((error: unknown): RenderOutcome => ({ success: false, error: errorText(error) }));

    result.renderMs = deps.now() - started;

    if (!rendered.success || !rendered.outputUri) {
      result.error = rendered.error ?? 'The render produced no output.';
      result.errorKind = classifyBenchError(result.error);

      return;
    }

    result.outcome = 'ok';
    await measureOutput(deps, benchCase, rendered.outputUri, result);
    await deps.discard(rendered.outputUri).catch(() => null);
  });

  return result;
}

/**
 * Renders every case that has no result yet, in order, saving a running marker before each and the result
 * after it. Cases are serial on purpose: the native engine serializes anyway, and parallel renders would
 * measure each other. Returns all results, earlier ones included.
 */
export async function runBench(options: {
  cases: readonly BenchCase[];
  deps: BenchDeps;
  state: BenchState;
  onProgress?: (progress: BenchProgress) => void;
}): Promise<BenchCaseResult[]> {
  const { cases, deps, onProgress } = options;

  const step = async (previous: Promise<BenchState>, benchCase: BenchCase, index: number): Promise<BenchState> => {
    const state = await previous;

    if (state.results.some((r) => r.id === benchCase.id)) {
      return state;
    }

    onProgress?.({ index, total: cases.length, phase: 'running', case: benchCase });
    await deps.save({ ...state, running: benchCase.id });

    const result = await runCase(deps, benchCase);
    const next = { ...state, running: null, results: [...state.results, result] };

    await deps.save(next);
    onProgress?.({ index, total: cases.length, phase: 'done', case: benchCase, result });

    return next;
  };

  const finished = await cases.reduce(
    (chain, benchCase, index) => step(chain, benchCase, index),
    Promise.resolve(options.state)
  );

  return finished.results;
}

/** What a relaunch tells the user: which case a dead app left running, or how many are already measured. */
export function describeResume(saved: BenchState, total: number): string | null {
  if (saved.running) {
    return `The app died while rendering ${saved.running}; it is recorded as KILLED. Start continues.`;
  }

  if (saved.results.length === 0) {
    return null;
  }

  return `${saved.results.length}/${total} cases already measured. Start continues.`;
}
