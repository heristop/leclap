import 'reflect-metadata';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { McpConfig } from '../src/config.js';
import { handleValidate } from '../src/tools/validateTemplate.js';
import { prepareCompose } from '../src/tools/composeVideo.js';

let outputDir: string;
let config: McpConfig;

beforeEach(async () => {
  outputDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-budget-')));
  config = { outputDir, mediaDir: outputDir, renderTimeoutMs: 1000, allowRemotion: false };
});

afterEach(async () => {
  await fs.rm(outputDir, { recursive: true, force: true });
});

// 19 KB of template: 64 placeholders of a 16 KB field, brought in by shared refs 4 096 times (4 GB once filled).
function fieldFan(): Record<string, unknown> {
  const card = {
    name: 's',
    type: 'color_background',
    options: { duration: 1 },
    text: Array.from({ length: 64 }, () => 'a{{ f }}'),
  };
  const partials: Array<Record<string, unknown>> = [{ id: 'L0', sections: [card] }];

  for (let level = 1; level <= 3; level++) {
    partials.push({
      id: `L${level}`,
      sections: Array.from({ length: 16 }, () => ({ type: 'partial', ref: `L${level - 1}` })),
    });
  }

  return {
    global: { fields: { f: { type: 'text', default: 'z'.repeat(16_384) } } },
    partials,
    sections: [{ type: 'partial', ref: 'L3' }],
  };
}

function textOf(result: unknown): string {
  return JSON.stringify(result);
}

describe('the expansion text budget on the MCP tools', () => {
  it('validate_template refuses a field the shared refs would multiply', async () => {
    const started = Date.now();
    const result = await handleValidate({ template: fieldFan() } as Parameters<typeof handleValidate>[0], config);

    expect(textOf(result)).toContain('partial_expansion_too_large');
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('compose_video refuses it before anything renders', async () => {
    const started = Date.now();
    const result = await prepareCompose({ template: fieldFan() } as Parameters<typeof prepareCompose>[0], config);

    expect('isError' in result && result.isError).toBe(true);
    expect(textOf(result)).toContain('partial_expansion_too_large');
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  // No fill at all: shared refs splice one section holding 2 000 filters 4 096 times (36 KB of template).
  function filterFan(): Record<string, unknown> {
    const card = {
      name: 's',
      type: 'color_background',
      options: { duration: 1 },
      filters: Array(2000).fill({ type: 'hflip' }),
    };
    const partials: Array<Record<string, unknown>> = [{ id: 'L0', sections: [card] }];

    for (let level = 1; level <= 3; level++) {
      partials.push({
        id: `L${level}`,
        sections: Array.from({ length: 16 }, () => ({ type: 'partial', ref: `L${level - 1}` })),
      });
    }

    return { global: {}, partials, sections: [{ type: 'partial', ref: 'L3' }] };
  }

  it('validate_template and compose_video refuse a fan of filters before the schema walks it', async () => {
    const started = Date.now();
    const validated = await handleValidate({ template: filterFan() } as Parameters<typeof handleValidate>[0], config);
    const composed = await prepareCompose({ template: filterFan() } as Parameters<typeof prepareCompose>[0], config);

    expect(textOf(validated)).toContain('partial_expansion_too_large');
    // compose_video reports the finding as text (its message names the ceiling).
    expect('isError' in composed && composed.isError).toBe(true);
    expect(textOf(composed)).toContain('expand past 2000000 nodes');
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});
