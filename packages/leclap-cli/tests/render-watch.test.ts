import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Engine from 'ffmpeg-video-composer';

// Each watch pass is a request of its own, with a fresh expansion budget. The engine's budget follows async
// work; this stand-in numbers each budget so a test can tell which one a pass ran in.
const budgets = new AsyncLocalStorage<number>();
let opened = 0;
const inNewRequestBudget = <T>(work: () => T): T => budgets.run(++opened, work);

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  inNewRequestBudget,
}));

const watched: { onChange?: () => void } = {};

vi.mock('../src/watch.js', () => ({
  watchPaths: (_paths: string[], onChange: () => void) => {
    watched.onChange = onChange;

    return () => {};
  },
}));

const { renderWatch } = await import('../src/render-watch');

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

describe('renderWatch', () => {
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-watch-'));

  afterEach(() => {
    vi.restoreAllMocks();
    process.removeAllListeners('SIGINT');
  });

  it('runs a pass queued during another in a budget of its own', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const seen: Array<number | undefined> = [];
    const gates = [deferred(), deferred(), deferred()];
    const opts = {
      templatePath: 't.json',
      projectConfig: { buildDir },
      quiet: true,
      posterOutcome: {},
      previewOutcome: {},
      prBlockOutcome: {},
    };
    const compile = async () => {
      const gate = gates[seen.length];
      seen.push(budgets.getStore());
      gate.resolve();
      await (seen.length === 2 ? release.promise : Promise.resolve());

      return path.join(buildDir, 'output.mp4');
    };
    const release = deferred();

    await inNewRequestBudget(() => renderWatch(opts, compile));
    inNewRequestBudget(() => watched.onChange?.());
    await gates[1].promise;
    // A change while the second pass renders: queued, run when it ends.
    inNewRequestBudget(() => watched.onChange?.());
    release.resolve();
    await gates[2].promise;

    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
  });

  it('names the dropped filters on the final line of a degraded pass', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const output = path.join(buildDir, 'output.mp4');
    fs.writeFileSync(output, 'x');
    const opts = {
      templatePath: 't.json',
      projectConfig: { buildDir },
      quiet: true,
      degraded: ['drawtext', 'drawtext'],
      posterOutcome: {},
      previewOutcome: {},
      prBlockOutcome: {},
    };

    await inNewRequestBudget(() => renderWatch(opts, async () => output));

    expect(log.mock.calls.map((call) => String(call[0])).join('\n')).toContain('Rendered (degraded: drawtext dropped)');
  });
});
