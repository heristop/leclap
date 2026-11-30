import { afterAll, beforeAll, describe, it } from 'vitest';
import { TemplateValidator } from '@/services/TemplateValidator';
import { expandForBuild, prepareMotion } from '@/director/prepare-build';
import type AbstractLogger from '@/platform/logging/AbstractLogger';
import type { ProjectConfig } from '@/core/types';
import {
  denseSection,
  dryCompile,
  FIELDS,
  medianMs,
  restoreAdapter,
  scaledTemplate,
  sequentially,
  scalingTable,
  useDryRun,
} from './probe-kit';

// Scaling probe: each pass of the TypeScript layer timed on one template grown to N sections, then one section with
// a growing subtitle track. A growth exponent k near 1 is linear; k near 2 over two size steps flags a quadratic
// pass. Prints, never asserts (timings are noisy).
// Run: pnpm --filter ffmpeg-video-composer perf:probe tests/perf/scaling.probe.ts
// PROBE_SIZES=10,40,160, PROBE_TEMPLATE=fast-curious, PROBE_RUNS=3, PROBE_DENSE=100,400,1600 override the defaults.

const SIZES = (process.env.PROBE_SIZES ?? '10,40,160').split(',').map(Number);
const DENSE = (process.env.PROBE_DENSE ?? '100,400,1600').split(',').map(Number);
const TEMPLATE = process.env.PROBE_TEMPLATE ?? 'fast-curious';
const RUNS = Number(process.env.PROBE_RUNS ?? '3');

function quiet(): void {}

const logger = { info: quiet, warn: quiet, error: quiet, debug: quiet } as unknown as AbstractLogger;

type Passes = Record<string, Array<{ n: number; ms: number }>>;

function record(passes: Passes, label: string, n: number, ms: number): void {
  (passes[label] ??= []).push({ n, ms });
}

function report(passes: Passes): string {
  return Object.entries(passes)
    .map(([label, rows]) => scalingTable(label, rows))
    .join('\n\n');
}

// One size of the scaled template: every pass timed, plus a line saying what was measured.
async function measureTemplate(n: number, passes: Passes): Promise<string> {
  const template = scaledTemplate(TEMPLATE, n);
  const validator = new TemplateValidator();
  const config = { fields: FIELDS, videoConfig: { scale: '1280:720' } } as unknown as ProjectConfig;
  const expanded = expandForBuild(template, logger, undefined, FIELDS);
  const verdict = validator.validateForRender(template, config);
  const commands = await dryCompile(template);

  record(passes, 'validateForRender', n, await medianMs(() => validator.validateForRender(template, config), RUNS));
  record(
    passes,
    'getMotionWarnings',
    n,
    await medianMs(() => validator.getMotionWarnings(template, undefined, FIELDS), RUNS)
  );
  record(passes, 'expandForBuild', n, await medianMs(() => expandForBuild(template, logger, undefined, FIELDS), RUNS));
  record(passes, 'prepareMotion', n, await medianMs(() => prepareMotion(structuredClone(expanded), {}), RUNS));
  record(passes, 'dryCompile (skipValidation)', n, await medianMs(() => dryCompile(template), RUNS));

  const failure = verdict.errors?.[0];

  return `n=${n}: ${expanded.sections?.length ?? 0} expanded sections, validation ${
    failure ? `failed (${failure.code}: ${failure.message})` : 'ok'
  }, ${commands.length} commands`;
}

async function measureDense(n: number, passes: Passes): Promise<void> {
  const template = denseSection(n);
  const validator = new TemplateValidator();
  const config = { videoConfig: { scale: '1280:720' } } as unknown as ProjectConfig;
  const failure = validator.validateForRender(template, config).errors?.[0];

  if (failure) throw new Error(`dense ${n}: ${failure.message}`);

  record(
    passes,
    'dense validateForRender',
    n,
    await medianMs(() => validator.validateForRender(template, config), RUNS)
  );
  record(passes, 'dense dryCompile', n, await medianMs(() => dryCompile(template), RUNS));
}

beforeAll(useDryRun);
afterAll(restoreAdapter);

describe(`scaling probe (${TEMPLATE})`, () => {
  it('times each pass at growing sizes', async () => {
    const passes: Passes = {};
    const notes: string[] = [];

    await sequentially(SIZES, async (n) => notes.push(await measureTemplate(n, passes)));

    console.log(`\n${notes.join('\n')}\n\n${report(passes)}\n`);
  });

  it('times one section with a growing subtitle track', async () => {
    const passes: Passes = {};

    await sequentially(DENSE, (n) => measureDense(n, passes));

    console.log(`\n${report(passes)}\n`);
  });
});
