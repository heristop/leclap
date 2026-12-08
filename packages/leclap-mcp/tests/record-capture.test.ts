import 'reflect-metadata';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CaptureError, type BrowserLike, type RecordEvidenceOptions, type RecordedSide } from 'ffmpeg-video-composer';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type { McpConfig } from '../src/config.js';
import { handleRecordCapture, type CaptureDeps } from '../src/tools/record-capture.js';

type Result = {
  isError?: boolean;
  content: { text?: string }[];
  structuredContent?: { captureId: string; sides: RecordedSide[] };
};

let outputDir: string;
let config: McpConfig;
let close: ReturnType<typeof vi.fn>;
let launch: Mock<CaptureDeps['launch']>;
let record: Mock<CaptureDeps['record']>;

const viewport = { name: 'desktop', width: 1280, height: 720 };
const base = { url: 'http://localhost:5173/', side: 'before' as const, viewports: [viewport], steps: [] };

function deps(): CaptureDeps {
  return { launch, record } as unknown as CaptureDeps;
}

function text(result: Result): string {
  return result.content.map((part) => part.text ?? '').join('\n');
}

beforeEach(async () => {
  outputDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-rec-')));
  config = {
    outputDir,
    mediaDir: '/unused',
    renderTimeoutMs: 60_000,
    allowCapture: true,
    captureHosts: ['localhost', '127.0.0.1', '[::1]'],
  };
  close = vi.fn(async () => undefined);
  launch = vi.fn<CaptureDeps['launch']>(async () => ({ close }) as unknown as BrowserLike);
  record = vi.fn<CaptureDeps['record']>(async (options) => {
    await fs.mkdir(options.rawDir, { recursive: true });
    const video = path.join(options.rawDir, 'desktop-before.webm');
    const cursorFile = path.join(options.rawDir, 'desktop-before.cursor.json');
    await Promise.all([fs.writeFile(video, 'v'), fs.writeFile(cursorFile, '{}')]);

    return [{ viewport: 'desktop', video, cursorFile, redact: [], warnings: [] }];
  });
});

afterEach(async () => {
  await fs.rm(outputDir, { recursive: true, force: true });
});

describe('record_capture host policy', () => {
  it('refuses a URL outside the allowed hosts, without launching a browser', async () => {
    const result = (await handleRecordCapture({ ...base, url: 'https://example.com/' }, config, deps())) as Result;

    expect(result.isError).toBe(true);
    expect(text(result)).toContain('capture_host_refused');
    expect(text(result)).toContain('example.com');
    expect(launch).not.toHaveBeenCalled();
  });

  it('refuses a file: goto step, without launching a browser', async () => {
    const steps = [{ action: 'goto', url: 'file:///etc/passwd' }];
    const result = (await handleRecordCapture({ ...base, steps }, config, deps())) as Result;

    expect(result.isError).toBe(true);
    expect(text(result)).toContain('capture_host_refused');
    expect(launch).not.toHaveBeenCalled();
  });

  it('refuses a goto step to another host, without launching a browser', async () => {
    const steps = [{ action: 'goto', url: 'https://evil.test/x' }];
    const result = (await handleRecordCapture({ ...base, steps }, config, deps())) as Result;

    expect(result.isError).toBe(true);
    expect(text(result)).toContain('capture_host_refused');
    expect(launch).not.toHaveBeenCalled();
  });

  it('refuses a non-http URL', async () => {
    const result = (await handleRecordCapture({ ...base, url: 'file:///etc/hosts' }, config, deps())) as Result;

    expect(result.isError).toBe(true);
    expect(launch).not.toHaveBeenCalled();
  });

  it('allows any port of an allowed host, and an IPv6 literal', async () => {
    for (const url of ['http://localhost:9/', 'http://127.0.0.1:65000/x', 'http://[::1]:3000/']) {
      const result = (await handleRecordCapture({ ...base, url }, config, deps())) as Result;

      expect(result.isError, url).toBeUndefined();
    }
  });

  it('launches the browser with the configured hosts', async () => {
    await handleRecordCapture(base, config, deps());

    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ allowHosts: config.captureHosts }));
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ allowHosts: config.captureHosts }));
  });
});

describe('record_capture input limits', () => {
  it.each([
    ['a viewport named ../x', { viewports: [{ ...viewport, name: '../x' }] }],
    ['51 steps', { steps: Array.from({ length: 51 }, () => ({ action: 'press', key: 'Tab' })) }],
    ['a wait of 10001 ms', { steps: [{ action: 'wait', ms: 10_001 }] }],
    ['5 viewports', { viewports: Array.from({ length: 5 }, (_, i) => ({ ...viewport, name: `v${i}` })) }],
    ['no viewport', { viewports: [] }],
    ['a viewport of 15 px', { viewports: [{ ...viewport, width: 15 }] }],
    ['a viewport of 3841 px', { viewports: [{ ...viewport, height: 3841 }] }],
    ['9 redact selectors', { redact: Array.from({ length: 9 }, () => '.x') }],
    ['an unknown step', { steps: [{ action: 'eval', code: 'x' }] }],
  ])('refuses %s as a validation error, before any browser', async (_name, patch) => {
    const result = (await handleRecordCapture({ ...base, ...patch }, config, deps())) as Result;

    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/^Invalid record_capture input/);
    expect(launch).not.toHaveBeenCalled();
  });

  it('accepts 50 steps, a wait of 10000 ms and 4 viewports', async () => {
    const steps = [
      ...Array.from({ length: 49 }, () => ({ action: 'press', key: 'Tab' })),
      { action: 'wait', ms: 10_000 },
    ];
    const viewports = Array.from({ length: 4 }, (_, i) => ({ ...viewport, name: `v${i}` }));

    const result = (await handleRecordCapture({ ...base, steps, viewports }, config, deps())) as Result;

    expect(result.isError).toBeUndefined();
  });
});

describe('record_capture result', () => {
  it('writes under <output-dir>/captures/<captureId>/ and returns the sides', async () => {
    const result = (await handleRecordCapture(base, config, deps())) as Result;
    const { captureId, sides } = result.structuredContent ?? { captureId: '', sides: [] };
    const dir = path.join(outputDir, 'captures', captureId);

    expect(captureId).toMatch(/^[\w-]+$/);
    expect(path.dirname(sides[0].video)).toBe(dir);
    await expect(fs.stat(sides[0].video)).resolves.toBeTruthy();
    await expect(fs.stat(sides[0].cursorFile ?? '')).resolves.toBeTruthy();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('records with a 10 s action timeout, the cursor on by default, and the page steps as the flow', async () => {
    await handleRecordCapture({ ...base, highlight: '#go', redact: ['.card'] }, config, deps());

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        side: 'before',
        baseUrl: base.url,
        actionTimeoutMs: 10_000,
        cursor: true,
        highlight: '#go',
        redact: ['.card'],
      })
    );
  });

  it('turns the cursor off on request', async () => {
    await handleRecordCapture({ ...base, cursor: false }, config, deps());

    expect(record).toHaveBeenCalledWith(expect.objectContaining({ cursor: false }));
  });

  it('closes the browser and removes the half-written folder when the recording fails', async () => {
    record.mockRejectedValueOnce(new Error('boom'));

    const result = (await handleRecordCapture(base, config, deps())) as Result;

    expect(result.isError).toBe(true);
    expect(text(result)).toContain('boom');
    expect(close).toHaveBeenCalledTimes(1);
    expect(await fs.readdir(path.join(outputDir, 'captures'))).toEqual([]);
  });
});

describe('record_capture failures', () => {
  it('returns the install command as an error result', async () => {
    launch.mockRejectedValueOnce(
      new CaptureError('capture_playwright_missing', 'capture needs Playwright: npm i -D playwright-core')
    );

    const result = (await handleRecordCapture(base, config, deps())) as Result;

    expect(result.isError).toBe(true);
    expect(text(result)).toContain('capture_playwright_missing');
    expect(text(result)).toContain('npm i -D playwright-core');
  });

  it('returns the browser install command when Chromium is missing', async () => {
    launch.mockRejectedValueOnce(
      new CaptureError(
        'capture_browser_missing',
        'Playwright is installed but Chromium is not: npx playwright-core install chromium'
      )
    );

    const result = (await handleRecordCapture(base, config, deps())) as Result;

    expect(text(result)).toContain('npx playwright-core install chromium');
  });

  it('launches nothing when the request was already aborted', async () => {
    const controller = new AbortController();

    controller.abort();
    const result = (await handleRecordCapture(base, config, deps(), controller.signal)) as Result;

    expect(result.isError).toBe(true);
    expect(text(result)).toContain('capture_aborted');
    expect(launch).not.toHaveBeenCalled();
  });

  it('closes the browser when the request is aborted during the run', async () => {
    const controller = new AbortController();

    record.mockImplementation(async () => {
      controller.abort();
      throw new CaptureError('capture_aborted', 'the capture was aborted');
    });
    const result = (await handleRecordCapture(base, config, deps(), controller.signal)) as Result;

    expect(result.isError).toBe(true);
    expect(text(result)).toContain('capture_aborted');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('returns an error result, not an exception, when the captures folder is a link out of the output dir', async () => {
    const elsewhere = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-rec-else-')));

    await fs.symlink(elsewhere, path.join(outputDir, 'captures'));
    const result = (await handleRecordCapture(base, config, deps())) as Result;

    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/captures folder/);
    expect(launch).not.toHaveBeenCalled();
    expect(await fs.readdir(elsewhere)).toEqual([]);
    await fs.rm(elsewhere, { recursive: true, force: true });
  });

  it('stops a run that outlasts the render timeout', async () => {
    function untilAborted(options: RecordEvidenceOptions): Promise<RecordedSide[]> {
      return new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => {
          reject(new CaptureError('capture_aborted', 'aborted'));
        });
      });
    }

    record.mockImplementation(untilAborted);

    const result = (await handleRecordCapture(base, { ...config, renderTimeoutMs: 20 }, deps())) as Result;

    expect(result.isError).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
