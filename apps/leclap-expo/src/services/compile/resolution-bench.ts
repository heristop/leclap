import { NATIVE_SMOKE_TEMPLATE } from './native-smoke';

// The on-device 4K bench (issue #212, point 3): the case matrix, the descriptor each case renders, how an
// output and a failure are read back, and the report with its verdict. Pure: the runner feeds it, the
// developer screen shows it. Nothing here reaches the export path.

export type BenchPlatform = 'android' | 'ios';
export type BenchEncoder = 'openh264' | 'videotoolbox' | 'mpeg4';
export type BenchResolution = '1080p' | '2160p';
export type BenchOrientation = 'landscape' | 'portrait';

/** Seconds each case renders: long enough for the encoder to reach steady state, short enough to run twelve. */
export const BENCH_SECONDS = 5;

/**
 * A 2160p render may take at most this many times the clip's length to count as usable: a 60 s export then
 * takes about eight minutes, past which nobody waits for an export to finish. Tune it here, with the doc.
 */
export const BENCH_MAX_REALTIME_FACTOR = 8;

const CODECS: Record<BenchEncoder, string> = {
  openh264: 'libopenh264',
  videotoolbox: 'h264_videotoolbox',
  mpeg4: 'mpeg4',
};

const FRAME_SHORT_SIDE: Record<BenchResolution, number> = { '1080p': 1080, '2160p': 2160 };

export interface BenchCase {
  id: string;
  encoder: BenchEncoder;
  /** The `-c:v` name handed to the engine for this case. */
  codec: string;
  resolution: BenchResolution;
  orientation: BenchOrientation;
  /** The frame the output must have. */
  width: number;
  height: number;
}

/** The encoder real exports use on a platform: the one whose 2160p result decides the verdict. */
export function primaryEncoder(platform: BenchPlatform): BenchEncoder {
  return platform === 'ios' ? 'videotoolbox' : 'openh264';
}

function benchCase(encoder: BenchEncoder, resolution: BenchResolution, orientation: BenchOrientation): BenchCase {
  const short = FRAME_SHORT_SIDE[resolution];
  const long = (short * 16) / 9;
  const landscape = orientation === 'landscape';

  return {
    id: `${encoder}-${resolution}-${orientation}`,
    encoder,
    codec: CODECS[encoder],
    resolution,
    orientation,
    width: landscape ? long : short,
    height: landscape ? short : long,
  };
}

/**
 * Every encoder at 1080p then 2160p, landscape then portrait, production encoder first. iOS builds ship no
 * openh264 (they encode with VideoToolbox), so asking it for openh264 would only measure a missing encoder.
 */
export function benchMatrix(platform: BenchPlatform): BenchCase[] {
  const encoders: BenchEncoder[] = [primaryEncoder(platform), 'mpeg4'];
  const resolutions: BenchResolution[] = ['1080p', '2160p'];
  const orientations: BenchOrientation[] = ['landscape', 'portrait'];

  return encoders.flatMap((encoder) =>
    resolutions.flatMap((resolution) => orientations.map((orientation) => benchCase(encoder, resolution, orientation)))
  );
}

const BENCH_SECTION_SECONDS = [1, BENCH_SECONDS - 1];

/**
 * The template a case renders: the two sections of the native engine check (a title card, then the clip with a
 * caption and a pulse), without its music so the frame size is the only thing that differs between cases.
 */
export function benchDescriptor(benchCaseToRender: BenchCase) {
  const base = JSON.parse(JSON.stringify(NATIVE_SMOKE_TEMPLATE)) as typeof NATIVE_SMOKE_TEMPLATE;
  const { music: _music, musicEnabled: _musicEnabled, audio: _audio, ...global } = base.global;

  return {
    ...base,
    meta: { name: `Resolution bench ${benchCaseToRender.id}` },
    global: {
      ...global,
      orientation: benchCaseToRender.orientation,
      // The schema names 2160p "4k".
      resolution: benchCaseToRender.resolution === '2160p' ? ('4k' as const) : ('1080p' as const),
    },
    sections: base.sections.map((section, index) => ({
      ...section,
      options: { ...section.options, duration: BENCH_SECTION_SECONDS[index] },
    })),
  };
}

/** ffprobe's integer level (51) as the label it is known by (5.1); null when it reports none. */
export function formatH264Level(level: number | undefined): string | null {
  if (level === undefined || !Number.isFinite(level) || level <= 0) return null;

  return `${Math.floor(level / 10)}.${level % 10}`;
}

export interface BenchProbe {
  codec: string | null;
  profile: string | null;
  level: string | null;
  width: number | null;
  height: number | null;
  pixFmt: string | null;
  bitRate: number | null;
  fps: number | null;
  durationSeconds: number | null;
}

interface RawStream {
  codec_type?: string;
  codec_name?: string;
  profile?: string;
  level?: number;
  width?: number;
  height?: number;
  pix_fmt?: string;
  bit_rate?: string;
  r_frame_rate?: string;
  duration?: string;
}

function numberOrNull(value: string | number | undefined): number | null {
  const parsed = typeof value === 'string' ? Number(value) : value;

  return parsed !== undefined && Number.isFinite(parsed) ? parsed : null;
}

function frameRate(value: string | undefined): number | null {
  const [numerator, denominator] = (value ?? '').split('/').map(Number);

  if (!numerator || !denominator) return null;

  return numerator / denominator;
}

/** What `ffprobe -show_streams -show_format -of json` says about the output's video stream; null without one. */
export function parseBenchProbe(output: string): BenchProbe | null {
  let parsed: { streams?: RawStream[]; format?: { duration?: string } };

  try {
    parsed = JSON.parse(output) as typeof parsed;
  } catch {
    return null;
  }

  const video = parsed.streams?.find((stream) => stream.codec_type === 'video');

  if (!video) return null;

  return {
    codec: video.codec_name ?? null,
    profile: video.profile ?? null,
    level: formatH264Level(video.level),
    width: numberOrNull(video.width),
    height: numberOrNull(video.height),
    pixFmt: video.pix_fmt ?? null,
    bitRate: numberOrNull(video.bit_rate),
    fps: frameRate(video.r_frame_rate),
    durationSeconds: numberOrNull(video.duration) ?? numberOrNull(parsed.format?.duration),
  };
}

export type BenchErrorKind = 'level_or_size_limit' | 'out_of_memory' | 'encoder_unavailable' | 'cancelled' | 'other';

// Order matters: a missing encoder also says "not found", and a size error can mention memory.
const ERROR_PATTERNS: ReadonlyArray<[BenchErrorKind, RegExp]> = [
  ['cancelled', /cancel/i],
  ['encoder_unavailable', /unknown encoder|encoder .*not found/i],
  ['out_of_memory', /cannot allocate memory|enomem|out of memory|rc=-12\b/i],
  ['level_or_size_limit', /level|picture size|too large|too big|maximum supported|exceeds|frame size/i],
];

/** A coarse reading of an engine error, for the verdict; the exact text is always kept next to it. */
export function classifyBenchError(message: string): BenchErrorKind {
  return ERROR_PATTERNS.find(([, pattern]) => pattern.test(message))?.[0] ?? 'other';
}

export interface BenchMemory {
  /** `proc-status` reads /proc/self/status (Android); `unavailable` where the platform exposes nothing. */
  source: 'proc-status' | 'unavailable';
  rssBeforeKb: number | null;
  /** The highest resident set seen while this case rendered (sampled, so a short spike can be missed). */
  peakRssKb: number | null;
  rssAfterKb: number | null;
  /** The kernel's own high-water mark for the whole process so far (VmHWM): never goes down between cases. */
  processPeakKb: number | null;
}

export interface BenchCaseResult {
  id: string;
  encoder: BenchEncoder;
  resolution: BenchResolution;
  orientation: BenchOrientation;
  expectedWidth: number;
  expectedHeight: number;
  /** `crashed`: the app died while this case ran (usually the system killing it for memory). */
  outcome: 'ok' | 'error' | 'crashed';
  /** The engine's exact message, H.264 level or size limits included. */
  error?: string;
  errorKind?: BenchErrorKind;
  renderMs: number | null;
  outputBytes: number | null;
  probe: BenchProbe | null;
  probeError?: string;
  /** Whether the probed frame is the one the case asked for; null when there is nothing to compare. */
  dimensionsMatch: boolean | null;
  memory: BenchMemory;
}

export interface BenchDevice {
  platform: BenchPlatform;
  osVersion: string;
  model: string;
  /** Free text from `?label=` on the deep link, to tell phones apart in a pasted report. */
  label?: string;
}

export type DeviceVerdict = 'capable' | 'refuse' | 'inconclusive';

export interface BenchVerdict {
  device: DeviceVerdict;
  reasons: string[];
  /** Whether the mpeg4 fallback rendered every 2160p case; null when it was not measured. */
  mpeg4Renders2160p: boolean | null;
}

export interface BenchReport {
  schema: 1;
  startedAt: string;
  finishedAt: string;
  device: BenchDevice;
  engine: { ffmpegVersion: string };
  clipSeconds: number;
  maxRealtimeFactor: number;
  cases: BenchCaseResult[];
  verdict: BenchVerdict;
}

type ReportInput = Pick<BenchReport, 'startedAt' | 'finishedAt' | 'device' | 'engine' | 'cases'>;

function reasonFor(result: BenchCaseResult): string | null {
  if (result.outcome === 'crashed') return `${result.id}: the app was killed while rendering`;

  if (result.outcome === 'error') return `${result.id}: failed (${result.errorKind ?? 'other'})`;

  if (result.dimensionsMatch !== true) {
    const asked = `${result.expectedWidth}x${result.expectedHeight}`;

    return `${result.id}: output is not the ${asked} frame asked for`;
  }

  const budget = BENCH_SECONDS * 1000 * BENCH_MAX_REALTIME_FACTOR;

  if (result.renderMs !== null && result.renderMs > budget) {
    return `${result.id}: too slow (${(result.renderMs / 1000).toFixed(1)} s for a ${BENCH_SECONDS} s clip, budget ${budget / 1000} s)`;
  }

  return null;
}

/**
 * Whether this phone could take 4K. Only the production encoder counts: both 2160p frames must render, come
 * out at the size asked for, and finish inside the time budget. It is inconclusive when the 1080p baseline
 * of that encoder did not render (the bench itself is then broken, not the phone) or a case is missing.
 */
export function benchVerdict(report: Pick<BenchReport, 'device' | 'cases'>): BenchVerdict {
  const primary = primaryEncoder(report.device.platform);
  const mine = report.cases.filter((c) => c.encoder === primary);
  const baseline = mine.filter((c) => c.resolution === '1080p');
  const target = mine.filter((c) => c.resolution === '2160p');
  const mpeg4 = report.cases.filter((c) => c.encoder === 'mpeg4' && c.resolution === '2160p');
  const mpeg4Renders2160p = mpeg4.length === 0 ? null : mpeg4.every((c) => c.outcome === 'ok');

  if (target.length < 2 || baseline.length < 2) {
    return { device: 'inconclusive', reasons: ['the production encoder has missing cases'], mpeg4Renders2160p };
  }

  if (baseline.some((c) => c.outcome !== 'ok')) {
    return { device: 'inconclusive', reasons: ['the 1080p baseline did not render'], mpeg4Renders2160p };
  }

  const reasons = target.map(reasonFor).filter((reason): reason is string => reason !== null);

  return { device: reasons.length === 0 ? 'capable' : 'refuse', reasons, mpeg4Renders2160p };
}

export function buildBenchReport(input: ReportInput): BenchReport {
  return {
    schema: 1,
    ...input,
    clipSeconds: BENCH_SECONDS,
    maxRealtimeFactor: BENCH_MAX_REALTIME_FACTOR,
    verdict: benchVerdict(input),
  };
}

export function serializeBenchReport(report: BenchReport): string {
  return JSON.stringify(report, null, 2);
}
