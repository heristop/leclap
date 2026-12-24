import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Leclap from '@/modules/leclap-ffmpeg';
import { CoreCompilationService } from './CoreCompilationService';
import { isFFmpegAvailable } from './ffmpegAvailability';
import { benchLogLine } from './resolution-bench-format';
import { parseProcStatus, trackPeak, type ProcMemory } from './process-memory';
import {
  benchDescriptor,
  benchMatrix,
  buildBenchReport,
  serializeBenchReport,
  type BenchCaseResult,
  type BenchDevice,
  type BenchPlatform,
  type BenchReport,
} from './resolution-bench';
import { resumeState, runBench, type BenchDeps, type BenchProgress, type BenchState } from './resolution-bench-runner';

// The device side of the 4K bench: the real render, ffprobe, file system and memory behind the runner's
// injected deps, plus the saved state that survives the app being killed mid-case. Reached only from the
// hidden resolution-bench screen.

const STATE_FILE = `${FileSystem.documentDirectory}resolution-bench-state.json`;
const REPORT_FILE = `${FileSystem.documentDirectory}resolution-bench-report.json`;
const MEMORY_SAMPLE_MS = 250;

const toPath = (uri: string): string => uri.replace(/^file:\/\//, '');

export const benchPlatform: BenchPlatform = Platform.OS === 'ios' ? 'ios' : 'android';

export function describeDevice(label?: string): BenchDevice {
  const constants = Platform.constants as { Model?: string; Brand?: string; Release?: string; osVersion?: string };
  const model = [constants.Brand, constants.Model].filter(Boolean).join(' ') || 'unknown (pass ?label=<model>)';

  return {
    platform: benchPlatform,
    osVersion: constants.Release ?? constants.osVersion ?? String(Platform.Version),
    model,
    ...(label ? { label } : {}),
  };
}

// Android keeps the process's memory in /proc/self/status; iOS gives JavaScript no equivalent, so null there.
async function readMemory(): Promise<ProcMemory | null> {
  if (benchPlatform !== 'android') return null;

  try {
    return parseProcStatus(await FileSystem.readAsStringAsync('file:///proc/self/status'));
  } catch {
    return null;
  }
}

function startSampling(tick: () => void): () => void {
  const timer = setInterval(tick, MEMORY_SAMPLE_MS);

  return () => {
    clearInterval(timer);
  };
}

export async function loadBenchState(): Promise<BenchState | null> {
  try {
    return JSON.parse(await FileSystem.readAsStringAsync(STATE_FILE)) as BenchState;
  } catch {
    return null;
  }
}

async function saveBenchState(state: BenchState): Promise<void> {
  await FileSystem.writeAsStringAsync(STATE_FILE, JSON.stringify(state));
}

export async function resetBench(): Promise<void> {
  await FileSystem.deleteAsync(STATE_FILE, { idempotent: true });
  await FileSystem.deleteAsync(REPORT_FILE, { idempotent: true });
}

function deviceDeps(clipPath: string): BenchDeps {
  return {
    render: (benchCase) =>
      // The bench option lifts the device resolution limits for this service only; nothing else builds one.
      new CoreCompilationService({ bench: { videoCodec: benchCase.codec } }).compile({
        descriptor: benchDescriptor(benchCase),
        clips: { footage: { path: clipPath, orientation: benchCase.orientation } },
      }),
    probe: (uri) => Leclap.probe(['-v', 'error', '-show_streams', '-show_format', '-of', 'json', toPath(uri)]),
    fileSize: async (uri) => {
      const info = await FileSystem.getInfoAsync(uri);

      return info.exists ? info.size : null;
    },
    now: () => Date.now(),
    readMemory,
    trackPeak: () => trackPeak(async () => (await readMemory())?.rssKb ?? null, startSampling),
    save: saveBenchState,
    discard: (uri) => FileSystem.deleteAsync(uri, { idempotent: true }),
  };
}

/** The report for these results, on this device and engine. */
export function reportFor(startedAt: string, cases: BenchCaseResult[], label?: string): BenchReport {
  return buildBenchReport({
    startedAt,
    finishedAt: new Date().toISOString(),
    device: describeDevice(label),
    engine: { ffmpegVersion: Leclap.version() },
    cases,
  });
}

export interface BenchRun {
  clipPath: string;
  label?: string;
  onProgress: (progress: BenchProgress) => void;
}

/**
 * Runs every case not yet measured (a relaunch continues where a killed app stopped, recording the case that
 * was running as crashed) and returns the finished report, also written next to the saved state.
 */
export async function runDeviceBench(run: BenchRun): Promise<BenchReport> {
  if (!isFFmpegAvailable()) throw new Error('The on-device video engine is not available in this build.');

  const cases = benchMatrix(benchPlatform);
  const saved = await loadBenchState();
  const state = resumeState(saved ?? { startedAt: new Date().toISOString(), results: [], running: null }, cases);

  const results = await runBench({
    cases,
    deps: deviceDeps(run.clipPath),
    state,
    onProgress: (progress) => {
      if (progress.result) console.log(benchLogLine(progress.result));

      run.onProgress(progress);
    },
  });

  const report = reportFor(state.startedAt, results, run.label);
  const json = serializeBenchReport(report);

  await FileSystem.writeAsStringAsync(REPORT_FILE, json);
  console.log(`LECLAP_RESBENCH_REPORT ${JSON.stringify(report)}`);

  return report;
}
