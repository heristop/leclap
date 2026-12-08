import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CaptureError, type BrowserLike, type RecordedSide } from 'ffmpeg-video-composer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runCapture, type CaptureOptions } from '../src/commands/capture';
import { KNOWN_COMMANDS } from '../src/args';
import { subCommands } from '../src/commands/sub-commands';

let dir: string;

const CONTENT = {
  viewports: [
    { name: 'desktop', sides: [{}, {}] },
    { name: 'mobile', sides: [{}, {}] },
  ],
};

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'capture-command-'));
  await mkdir(path.join(dir, 'pr'));
  await writeFile(
    path.join(dir, 'leclap.config.json'),
    JSON.stringify({
      viewports: [
        { name: 'desktop', width: 1280, height: 720 },
        { name: 'mobile', width: 390, height: 844 },
      ],
    })
  );
  await writeFile(path.join(dir, 'pr', 'content.json'), JSON.stringify(CONTENT));
  await writeFile(path.join(dir, 'flow.mjs'), 'export default async () => {};\n');
});

function options(extra: Partial<CaptureOptions> = {}): CaptureOptions {
  return { side: 'after', flow: 'flow.mjs', cwd: dir, ...extra };
}

const browser = (): BrowserLike => ({ newContext: vi.fn(), close: vi.fn(async () => {}) });

describe('leclap capture', () => {
  it('is registered next to the other commands', () => {
    expect(Object.keys(subCommands)).toContain('capture');
    expect(KNOWN_COMMANDS).toContain('capture');
  });

  it('prints the install command', async () => {
    const launch = vi.fn(async () => {
      throw new CaptureError('capture_playwright_missing', 'capture needs Playwright: npm i -D playwright-core');
    });
    const report = await runCapture(options(), { launch });

    expect(report.ok).toBe(false);
    expect(report.stderr.join('\n')).toContain('npm i -D playwright-core');
    expect(report.stderr.join('\n')).not.toContain('    at ');
  });

  it('refuses a side that is not before or after', async () => {
    const report = await runCapture(options({ side: 'during' }), {});

    expect(report).toMatchObject({ ok: false, stderr: ['capture side must be before or after'] });
  });

  it('names a flow file that does not exist', async () => {
    const report = await runCapture(options({ flow: 'nope.mjs' }), {});

    expect(report.ok).toBe(false);
    expect(report.stderr[0]).toContain(path.join(dir, 'nope.mjs'));
  });

  it('records every viewport, prints them with --json and writes the highlight', async () => {
    const recorded = (name: string): RecordedSide => ({
      viewport: name,
      video: path.join(dir, 'pr', 'raw', `${name}-after.webm`),
      highlight: { x: 1, y: 2, w: 30, h: 40 },
      redact: [],
      warnings: [],
    });
    const record = vi.fn(async () => [recorded('desktop'), recorded('mobile')]);
    const opened = browser();
    const launch = vi.fn(async () => opened);
    const report = await runCapture(options({ json: true, highlight: '#add', baseUrl: 'http://localhost:5000' }), {
      launch,
      record,
    });

    expect(report.ok).toBe(true);
    expect(JSON.parse(report.stdout)).toHaveLength(2);
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ allowHosts: ['localhost'] }));
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        side: 'after',
        baseUrl: 'http://localhost:5000',
        highlight: '#add',
        allowHosts: ['localhost'],
        rawDir: path.join(dir, 'pr', 'raw'),
        viewports: [
          { name: 'desktop', width: 1280, height: 720 },
          { name: 'mobile', width: 390, height: 844 },
        ],
      })
    );
    expect(opened.close).toHaveBeenCalled();

    const content = JSON.parse(await readFile(path.join(dir, 'pr', 'content.json'), 'utf8'));

    expect(content.viewports[0].sides[1].highlight).toBeDefined();
  });

  it('asks for a viewport when the project has none', async () => {
    await writeFile(path.join(dir, 'leclap.config.json'), '{}');

    const report = await runCapture(options(), { launch: async () => browser(), record: async () => [] });

    expect(report.stderr.join('\n')).toContain('viewports');
  });
});
