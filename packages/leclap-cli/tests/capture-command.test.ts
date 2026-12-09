import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CaptureError, type BrowserLike, type LaunchOptions, type RecordedSide } from 'ffmpeg-video-composer';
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

  it('names a content file without viewports before the browser launches', async () => {
    await writeFile(path.join(dir, 'pr', 'content.json'), JSON.stringify({ title: 'x' }));

    const launch = vi.fn(async () => browser());
    const report = await runCapture(options(), { launch });

    expect(report.ok).toBe(false);
    expect(report.stderr.join('\n')).toContain(`${path.join('pr', 'content.json')} has no viewports[]`);
    expect(report.stderr.join('\n')).not.toContain('findIndex');
    expect(launch).not.toHaveBeenCalled();
  });

  it('names a project viewport that the content does not list before the browser launches', async () => {
    await writeFile(
      path.join(dir, 'pr', 'content.json'),
      JSON.stringify({ viewports: [{ name: 'desktop', sides: [{}, {}] }] })
    );

    const launch = vi.fn(async () => browser());
    const report = await runCapture(options(), { launch });

    expect(report.ok).toBe(false);
    expect(report.stderr.join('\n')).toContain(`viewport "mobile" is not in ${path.join('pr', 'content.json')}`);
    expect(launch).not.toHaveBeenCalled();
  });

  it('names a viewport without the recorded side before the browser launches', async () => {
    await writeFile(
      path.join(dir, 'pr', 'content.json'),
      JSON.stringify({ viewports: [{ name: 'desktop', sides: [{}] }, { name: 'mobile' }] })
    );

    const launch = vi.fn(async () => browser());
    const report = await runCapture(options(), { launch });

    expect(report.ok).toBe(false);
    expect(report.stderr.join('\n')).toContain('viewport "desktop"');
    expect(report.stderr.join('\n')).toContain('has no after side');
    expect(launch).not.toHaveBeenCalled();
  });

  it('names a content file that is not an object before the browser launches', async () => {
    await writeFile(path.join(dir, 'pr', 'content.json'), 'null');

    const launch = vi.fn(async () => browser());
    const report = await runCapture(options(), { launch });

    expect(report.ok).toBe(false);
    expect(report.stderr.join('\n')).toContain('has no viewports[]');
    expect(launch).not.toHaveBeenCalled();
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
    const launch = vi.fn(async (_options?: LaunchOptions) => opened);
    const report = await runCapture(options({ json: true, highlight: '#add', baseUrl: 'http://localhost:5000' }), {
      launch,
      record,
    });

    expect(report.ok).toBe(true);
    expect(JSON.parse(report.stdout)).toHaveLength(2);
    expect(launch.mock.calls[0][0]).not.toHaveProperty('allowHosts');
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        side: 'after',
        baseUrl: 'http://localhost:5000',
        highlight: '#add',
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

  it('guards the base host and every --allow-host when given', async () => {
    const record = vi.fn(async () => []);
    const launch = vi.fn(async () => browser());

    await runCapture(options({ baseUrl: 'http://localhost:5000', allowHost: ['fonts.example'] }), { launch, record });

    const hosts = ['localhost', 'fonts.example'];

    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ allowHosts: hosts }));
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ allowHosts: hosts }));
  });

  it('refuses --app, --build and --port without --serve', async () => {
    const report = await runCapture(options({ app: 'x', port: '1' }), {});

    expect(report).toMatchObject({ ok: false, stderr: ['--app, --port only apply with --serve'] });
  });

  it('refuses --base-url together with --serve', async () => {
    const report = await runCapture(options({ serve: 'x', baseUrl: 'http://localhost:1' }), {});

    expect(report.ok).toBe(false);
    expect(report.stderr[0]).toContain('--base-url cannot be used with --serve');
  });

  it('asks for a viewport when the project has none', async () => {
    await writeFile(path.join(dir, 'leclap.config.json'), '{}');

    const report = await runCapture(options(), { launch: async () => browser(), record: async () => [] });

    expect(report.stderr.join('\n')).toContain('viewports');
  });
});
