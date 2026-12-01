import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { compile, container, loadConfig } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import { DryRunFFmpeg } from '../fixtures/dry-run-ffmpeg';
import { testBuildDir } from '../fixtures/build-dir';
import { APP_PARTIALS } from '../../../leclap-creative-kit/src/partials.generated';

// Shared kit of the perf probes: a bundled template scaled to N sections, and a compile through the dry-run
// FFmpeg adapter, so a probe measures the TypeScript layer (expansion, lowering, filtergraph assembly) alone.

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
export const libDir = path.resolve(repoRoot, 'packages/leclap-creative-kit/src/library');
export const templatesDir = path.resolve(repoRoot, 'packages/leclap-creative-kit/src/templates');

export const FIELDS: Record<string, string> = {
  form_1_firstname: 'Alex',
  optionA1: 'Tea',
  optionB1: 'Coffee',
  optionA2: 'Beach',
  optionB2: 'Mountains',
  optionA3: 'Cats',
  optionB3: 'Dogs',
};

type Section = Record<string, unknown>;

export function readTemplate(id: string): TemplateDescriptor {
  return JSON.parse(fs.readFileSync(path.resolve(templatesDir, `${id}.json`), 'utf8')) as TemplateDescriptor;
}

/**
 * `id` with its rendered sections repeated until the template holds about `count` of them (partials count once,
 * though they expand to several). Names and partial prefixes take a copy suffix so every section stays unique.
 */
export function scaledTemplate(id: string, count: number): TemplateDescriptor {
  const raw = readTemplate(id);
  const own = (raw as { partials?: unknown[] }).partials ?? [];
  const sections = (raw.sections ?? []) as unknown as Section[];
  const forms = sections.filter((section) => section.type === 'form');
  const body = sections.filter((section) => section.type !== 'form');

  if (count > 0 && body.length === 0) throw new Error(`template "${id}" has no non-form section to repeat`);

  const scaled: Section[] = [];

  for (let copy = 0; scaled.length < count; copy += 1) {
    for (const section of body) {
      if (scaled.length >= count) break;

      const clone = structuredClone(section);

      if (typeof clone.name === 'string') clone.name = `${clone.name}_c${copy}`;

      if (typeof clone.prefix === 'string') clone.prefix = `c${copy}_${clone.prefix}`;

      scaled.push(clone);
    }
  }

  return {
    ...raw,
    global: { ...raw.global, musicEnabled: false },
    // The catalog partials ride on the template, as creative-kit hosts pass them.
    partials: [...APP_PARTIALS, ...own],
    sections: [...forms, ...scaled],
  } as unknown as TemplateDescriptor;
}

// Records the commands the engine runs. The probes stay off `onManifest`: building a manifest spawns
// `ffmpeg -version` and digests the graph, which would be timed with every compile.
class RecordingDryRun extends DryRunFFmpeg {
  commands: string[] = [];
  private readonly inner = new DryRunFFmpeg();

  override execute = (command: string): Promise<{ rc: number }> => {
    this.commands.push(command);

    return this.inner.execute(command);
  };
}

let realAdapter: AbstractFFmpeg | undefined;
let recorder: RecordingDryRun | undefined;

/** loadConfig initialises the platform; then the real adapter is swapped for the dry run. */
export async function useDryRun(): Promise<void> {
  await loadConfig(path.resolve(templatesDir, 'fast-curious.json'));
  realAdapter = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
  recorder = new RecordingDryRun();
  container.registerInstance('ffmpegAdapter', recorder);
}

export function restoreAdapter(): void {
  if (realAdapter) container.registerInstance('ffmpegAdapter', realAdapter);
}

export function videoPaths(descriptor: TemplateDescriptor): Record<string, string> {
  const paths: Record<string, string> = {};

  for (const section of descriptor.sections ?? []) {
    if (section.type === 'project_video') paths[section.name] = `/media/${section.name}.mp4`;
  }

  return paths;
}

/** One dry-run compile; resolves the commands the engine ran. */
export async function dryCompile(descriptor: TemplateDescriptor, suite = 'perf-probe'): Promise<string[]> {
  const config = {
    buildDir: testBuildDir(suite),
    assetsDir: libDir,
    currentLocale: 'en',
    fields: FIELDS,
    userVideoPaths: videoPaths(descriptor),
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig: { orientation: descriptor.global?.orientation ?? 'landscape', scale: '1280:720' },
    skipValidation: true,
    logLevel: 'silent',
  } as unknown as ProjectConfig;

  if (!recorder) throw new Error('call useDryRun() before dryCompile()');

  recorder.commands = [];

  if ((await compile(config, descriptor)) === null) throw new Error('dry-run compile failed');

  return recorder.commands;
}

/** Runs `step` over `items` one after the other (a probe must never overlap two compiles). */
export function sequentially<T>(
  items: readonly T[],
  step: (item: T, index: number) => Promise<unknown>
): Promise<void> {
  return items.reduce<Promise<void>>(
    (chain, item, index) =>
      chain.then(async () => {
        await step(item, index);
      }),
    Promise.resolve()
  );
}

/** Median wall time of `fn` over `runs` runs, after one warmup. */
export async function medianMs(fn: () => unknown, runs = 3): Promise<number> {
  await fn();
  const samples: number[] = [];

  await sequentially(Array.from({ length: runs }), async () => {
    const started = performance.now();
    await fn();
    samples.push(performance.now() - started);
  });

  samples.sort((a, b) => a - b);

  return samples[Math.floor(samples.length / 2)];
}

/** Each size's time, and the growth exponent between consecutive sizes (1 = linear, 2 = quadratic). */
export function scalingTable(label: string, rows: Array<{ n: number; ms: number }>): string {
  const lines = rows.map((row, index) => {
    const previous = rows[Math.max(0, index - 1)];
    const exponent = index > 0 ? Math.log(row.ms / previous.ms) / Math.log(row.n / previous.n) : NaN;

    return `${label.padEnd(28)} n=${String(row.n).padStart(5)}  ${row.ms.toFixed(1).padStart(9)} ms  ${
      Number.isNaN(exponent) ? '' : `k=${exponent.toFixed(2)}`
    }`;
  });

  return lines.join('\n');
}

/** One 60 s colour card with a word-timed subtitle track of `count` words (and the schema's 24 flash graphics at most). */
export function denseSection(count: number): TemplateDescriptor {
  const words = Array.from({ length: count }, (_, at) => ({
    text: `word${at}`,
    start: (at * 60) / count,
    end: ((at + 0.8) * 60) / count,
  }));
  const graphics = Array.from({ length: Math.min(count, 24) }, (_, at) => ({
    type: 'flash',
    at: at * 2.5,
    duration: 0.3,
  }));

  return {
    global: { orientation: 'landscape', musicEnabled: false },
    sections: [
      {
        name: 'dense',
        type: 'color_background',
        options: { backgroundColor: '#101010', duration: 60 },
        graphics,
        subtitles: { words, karaoke: 'word' },
      },
    ],
  } as unknown as TemplateDescriptor;
}

/** A positive integer from the environment (`''` counts as unset); fails before any measuring on anything else. */
export function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];

  if (raw === undefined || raw.trim() === '') return fallback;

  const value = Number(raw);

  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer, got "${raw}"`);

  return value;
}

/** A comma-separated list of positive integers from the environment (`''` counts as unset). */
export function intListEnv(name: string, fallback: readonly number[]): number[] {
  const raw = process.env[name];

  if (raw === undefined || raw.trim() === '') return [...fallback];

  return raw.split(',').map((part) => {
    const value = Number(part.trim());

    if (part.trim() === '' || !Number.isInteger(value) || value <= 0) {
      throw new Error(`${name} must be a comma-separated list of positive integers, got "${raw}"`);
    }

    return value;
  });
}

/** A string from the environment; `''` counts as unset. */
export function strEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();

  if (!raw) return undefined;

  return raw;
}
