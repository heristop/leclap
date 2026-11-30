import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from '../fixtures/build-dir';
import {
  dryCompile,
  intEnv,
  libDir,
  restoreAdapter,
  scaledTemplate,
  sequentially,
  strEnv,
  useDryRun,
} from './probe-kit';

// Repeated-render memory probe: the same template compiled back to back through the dry-run adapter, the heap
// measured after a forced GC every few renders. A steady per-render growth after the warmup is a leak (a module
// cache without bounds, a singleton holding per-render state, a listener never removed). Also counts the process
// listeners and temp entries a render leaves behind. Prints, never asserts.
// Run: pnpm --filter ffmpeg-video-composer perf:probe tests/perf/memory.probe.ts
// PROBE_RENDERS=60, PROBE_SECTIONS=20, PROBE_TEMPLATE=fast-curious, PROBE_HEAP_SNAPSHOT=<dir> (writes first/last).
// PROBE_REAL=<fixture> renders tests/fixtures/<fixture>.json with the real FFmpeg instead (put an FFmpeg with
// drawtext first on PATH, e.g. mise's), and also counts the FFmpeg child processes still alive after each render.

const RENDERS = intEnv('PROBE_RENDERS', 60);
const SECTIONS = intEnv('PROBE_SECTIONS', 20);
const TEMPLATE = strEnv('PROBE_TEMPLATE') ?? 'fast-curious';
const SNAPSHOTS = strEnv('PROBE_HEAP_SNAPSHOT');
const REAL = strEnv('PROBE_REAL');
const WARMUP = REAL ? 1 : 5;
const here = path.dirname(fileURLToPath(import.meta.url));

const gc = (globalThis as { gc?: () => void }).gc;

function settledHeap(): number {
  gc?.();
  gc?.();

  return process.memoryUsage().heapUsed;
}

function listenerCount(): number {
  return process.eventNames().reduce((sum, name) => sum + process.listenerCount(name), 0);
}

// The probe runs with a private TMPDIR (set in beforeAll), so only entries this process's renders left behind count.
let privateTmp = '';
const realTmp = process.env.TMPDIR;

function tempEntries(): number {
  return fs.readdirSync(privateTmp).length;
}

// FFmpeg/ffprobe processes this probe's process tree still runs (a render that settled should leave none). pgrep
// exits 1 when nothing matches; any other failure (no pgrep, a signal) is unknown, not zero.
function liveChildren(): string {
  try {
    const out = execFileSync('pgrep', ['-P', String(process.pid)], { encoding: 'utf8' });

    return String(out.split('\n').filter(Boolean).length);
  } catch (error) {
    return (error as { status?: number }).status === 1 ? '0' : 'n/a';
  }
}

async function realCompile(descriptor: TemplateDescriptor): Promise<void> {
  const config = { buildDir: testBuildDir('perf-memory'), assetsDir: libDir, currentLocale: 'en' } as ProjectConfig;

  if ((await compile(config, structuredClone(descriptor))) === null) throw new Error('render failed');
}

function snapshot(name: string): void {
  if (!SNAPSHOTS) return;

  fs.mkdirSync(SNAPSHOTS, { recursive: true });
  v8.writeHeapSnapshot(path.join(SNAPSHOTS, `${name}.heapsnapshot`));
}

function restoreTmpdir(): void {
  if (realTmp !== undefined) {
    process.env.TMPDIR = realTmp;

    return;
  }

  delete process.env.TMPDIR;
}

beforeAll(async () => {
  privateTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-memory-probe-'));
  process.env.TMPDIR = privateTmp;

  if (!REAL) await useDryRun();
});
afterAll(() => {
  restoreAdapter();

  restoreTmpdir();

  fs.rmSync(privateTmp, { recursive: true, force: true });
});

describe(`memory probe (${REAL ?? `${TEMPLATE}, ${SECTIONS} sections`})`, () => {
  it('measures heap growth across repeated renders', async () => {
    if (!gc) throw new Error('run with --expose-gc (vitest.probe.config.ts sets it)');

    const template = REAL
      ? (JSON.parse(fs.readFileSync(path.resolve(here, `../fixtures/${REAL}.json`), 'utf8')) as TemplateDescriptor)
      : scaledTemplate(TEMPLATE, SECTIONS);
    const every = REAL ? 1 : 10;
    const rows: string[] = [];
    let previousHeap = 0;

    function renderOnce(): Promise<unknown> {
      return REAL ? realCompile(template) : dryCompile(template);
    }

    await sequentially(Array.from({ length: WARMUP }), renderOnce);

    const baseline = { heap: settledHeap(), listeners: listenerCount(), temp: tempEntries() };
    previousHeap = baseline.heap;
    snapshot('after-warmup');

    await sequentially(Array.from({ length: RENDERS }), async (_, index) => {
      const render = index + 1;
      await renderOnce();

      if (render % every === 0) {
        const heap = settledHeap();

        rows.push(
          `after ${String(render).padStart(4)} renders  heap ${(heap / 1048576).toFixed(2).padStart(8)} MB  ` +
            `Δ/render ${((heap - previousHeap) / every / 1024).toFixed(1).padStart(7)} KB (since last row)  ` +
            `listeners ${listenerCount() - baseline.listeners}  temp entries ${tempEntries() - baseline.temp}  ` +
            `children ${liveChildren()}`
        );
        previousHeap = heap;
      }
    });

    snapshot('after-renders');
    console.log(`\nbaseline heap ${(baseline.heap / 1048576).toFixed(2)} MB\n${rows.join('\n')}\n`);
  });
});
