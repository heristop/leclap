import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type * as Engine from 'ffmpeg-video-composer';

const compiled = vi.hoisted(() => ({ file: '' }));

// These tests replace the compile, so there is no FFmpeg whose capabilities the render gate should probe.
vi.stubEnv('FVC_CAPABILITY_PROBE', '0');

vi.mock('ffmpeg-video-composer', async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  compile: async () => compiled.file,
}));

const content = {
  ticket: 'SHOP-482',
  summary: 'Add to cart is now a button that opens the cart',
  viewports: [
    {
      name: 'desktop',
      sides: [
        { capture: 'raw/before.webm', pane: { title: 'A link nobody sees' } },
        { capture: 'raw/after.webm', pane: { title: 'One obvious button' } },
      ],
    },
  ],
};

// Each render expands and validates the evidence template for real (only the compile is replaced): a few
// seconds on a busy runner, past vitest's 5 s default.
describe('render --pr-block', { timeout: 30_000 }, () => {
  let tmp: string;
  let stdout: string[];
  let previousCwd: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-block-'));
    await fs.mkdir(path.join(tmp, 'raw'));
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    await Promise.all(['before', 'after'].map((side) => fs.writeFile(path.join(tmp, 'raw', `${side}.webm`), webm)));
    compiled.file = path.join(tmp, 'compiled.mp4');
    await fs.writeFile(compiled.file, 'video');
    await fs.writeFile(path.join(tmp, 'content.json'), JSON.stringify(content));
    previousCwd = process.cwd();
    process.chdir(tmp);
    stdout = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      stdout.push(String(chunk));

      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    await fs.rm(tmp, { recursive: true, force: true });
  });

  async function renderJson(extra: Record<string, unknown>, contentFile = 'content.json') {
    const { render } = await import('../src/commands/render');
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const output = path.join(tmp, 'out', 'evidence.mp4');
    let code = 0;
    await render
      .run?.({
        args: { template: 'evidence', json: true, content: contentFile, output, ...extra },
        rawArgs: [],
      } as never)
      .catch(() => {
        code = Number(exit.mock.calls.at(-1)?.[0] ?? 0);
      });

    return { code, json: JSON.parse(stdout.join('') || '{}'), output };
  }

  it('writes <output>.pr.md beside the video and names it in the --json result', async () => {
    const { code, json, output } = await renderJson({ 'pr-block': 'github' });
    const block = path.join(path.dirname(output), 'evidence.pr.md');

    expect(code).toBe(0);
    expect(json.prBlock).toBe(block);
    expect(await fs.readFile(block, 'utf8')).toBe(
      '### Evidence: SHOP-482\n\nAdd to cart is now a button that opens the cart\n\nBefore and after on desktop.\n\n{{VIDEO_URL}}\n'
    );
  });

  it('writes the GitLab form with --pr-block gitlab', async () => {
    const { output } = await renderJson({ 'pr-block': 'gitlab' });

    expect(await fs.readFile(path.join(path.dirname(output), 'evidence.pr.md'), 'utf8')).toContain(
      '![Evidence video: SHOP-482]({{VIDEO_URL}})'
    );
  });

  it('clears the previous pass block when the next pass fails', async () => {
    const { prBlockFor } = await import('../src/render-sidecars');
    const outcome = { current: '/old.pr.md' };

    expect(() =>
      prBlockFor({ prBlock: 'github', prBlockOutcome: outcome } as never, { fields: {} } as never)
    ).toThrow();
    expect(outcome.current).toBeUndefined();
  });

  it('writes nothing without the flag', async () => {
    const { json, output } = await renderJson({});

    expect(json).not.toHaveProperty('prBlock');
    await expect(fs.stat(path.join(path.dirname(output), 'evidence.pr.md'))).rejects.toThrow();
  });

  it('refuses an unknown host before rendering', async () => {
    const { code, json } = await renderJson({ 'pr-block': 'bitbucket' });

    expect(code).toBe(1);
    expect(json).toEqual({ ok: false, error: '--pr-block takes the host: github or gitlab' });
  });

  it('refuses a render with no ticket, before compiling', async () => {
    await fs.writeFile(path.join(tmp, 'no-ticket.json'), JSON.stringify({ ...content, ticket: undefined }));
    const { code, json, output } = await renderJson({ 'pr-block': 'github' }, 'no-ticket.json');

    expect(code).toBe(1);
    expect(json.error).toContain('--pr-block needs a ticket in the content');
    await expect(fs.stat(output)).rejects.toThrow();
  });

  it('writes one block per format with --formats', async () => {
    const { code } = await renderJson({ 'pr-block': 'github', formats: 'landscape,portrait' });

    expect(code).toBe(0);
    await Promise.all(
      ['landscape', 'portrait'].map((format) =>
        expect(fs.stat(path.join(tmp, 'out', `evidence-${format}.pr.md`))).resolves.toBeTruthy()
      )
    );
  });
});
