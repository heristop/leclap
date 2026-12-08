import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { CaptureError, launchCaptureBrowser, type RecordedSide } from 'ffmpeg-video-composer';
import { getSample } from 'ffmpeg-video-composer/samples';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The whole path of an evidence video made by an agent: record_capture before and after against a local two-state
// page (real Chromium), then compose_video on the packaged evidence template with the recordings, their rects and
// the pointer track (real FFmpeg, through the built server's forked worker).

const packageDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const engineDir = path.join(path.dirname(packageDir), 'ffmpeg-video-composer');
// Not under the OS temp dir: the engine reads that one freely, which would hide a missing grant.
const workDir = path.join(packageDir, '.vitest', `capture-to-compose-${process.pid}`);

const PAGE = `<!doctype html><title>demo</title>
<body style="margin:0;font:32px sans-serif;background:#fff">
<h1 id="title">Old title</h1>
<button id="go" style="font-size:28px;margin:12px">Go</button>
<div id="panel" style="margin:12px;padding:12px;background:#ddd;width:300px;height:80px">panel</div>
<p id="secret" style="margin:0 12px">secret@example.com</p>
<script>document.getElementById('go').onclick=()=>{document.getElementById('title').textContent='New title';document.getElementById('panel').style.background='#7c83fd'}</script>`;

async function ffmpegAvailable(): Promise<boolean> {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });

    return true;
  } catch {
    return false;
  }
}

// Why the run cannot happen here, or undefined: the skip is printed, never silent.
async function unavailable(): Promise<string | undefined> {
  if (!(await ffmpegAvailable())) return 'ffmpeg is not on PATH';

  try {
    const browser = await launchCaptureBrowser({ resolveFrom: engineDir });

    await browser.close();
  } catch (error) {
    if (error instanceof CaptureError) return `${error.code}: ${error.message}`;

    return `the browser did not start: ${error instanceof Error ? error.message : String(error)}`;
  }

  return undefined;
}

const reason = await unavailable();

if (reason) console.warn(`[capture-to-compose] SKIPPED: ${reason}`);

type Called = { isError?: boolean; content: { text?: string }[]; structuredContent?: Record<string, unknown> };

describe.skipIf(reason !== undefined)('record_capture to compose_video', () => {
  let server: http.Server;
  let client: Client;
  let origin: string;

  beforeAll(async () => {
    await fs.mkdir(path.join(workDir, 'out'), { recursive: true });
    await fs.mkdir(path.join(workDir, 'media'), { recursive: true });
    // The built server is what forks the render worker.
    execFileSync('npx', ['tsdown'], { cwd: packageDir, stdio: 'ignore' });

    server = http.createServer((_request, response) => {
      response.setHeader('content-type', 'text/html');
      response.end(PAGE);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

    client = new Client({ name: 'capture-to-compose', version: '0.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: 'node',
        args: [path.join(packageDir, 'dist', 'index.js'), '--allow-capture', '--capture-hosts', '127.0.0.1'],
        // The project the capture runs in: Playwright resolves from here.
        cwd: engineDir,
        env: {
          ...(process.env as Record<string, string>),
          LECLAP_MCP_OUTPUT_DIR: path.join(workDir, 'out'),
          LECLAP_MCP_MEDIA_DIR: path.join(workDir, 'media'),
        },
      })
    );
  }, 60_000);

  afterAll(async () => {
    await client.close();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await fs.rm(workDir, { recursive: true, force: true });
  });

  async function call(name: string, args: Record<string, unknown>): Promise<Called> {
    return (await client.callTool({ name, arguments: args }, { timeout: 170_000 })) as unknown as Called;
  }

  async function capture(side: 'before' | 'after', steps: unknown[]): Promise<RecordedSide> {
    const result = await call('record_capture', {
      url: origin,
      side,
      viewports: [{ name: 'desktop', width: 640, height: 480 }],
      steps,
      highlight: '#panel',
      redact: ['#secret'],
    });

    expect(result.isError, JSON.stringify(result.content)).toBeUndefined();

    return (result.structuredContent as { sides: RecordedSide[] }).sides[0];
  }

  it('renders a verified evidence video from the recordings, their rects and the pointer track', async () => {
    const before = await capture('before', [{ action: 'wait', ms: 2500 }]);
    const after = await capture('after', [
      { action: 'click', selector: '#go' },
      { action: 'wait', ms: 2500 },
    ]);

    expect(before.highlight).toBeDefined();
    expect(after.cursorFile).toBeDefined();
    expect(before.video.startsWith(path.join(await fs.realpath(workDir), 'out', 'captures'))).toBe(true);

    const side = (recorded: RecordedSide, title: string, cursor?: string) => ({
      capture: recorded.video,
      pane: { title },
      highlight: recorded.highlight,
      redact: recorded.redact,
      ...(cursor ? { cursor } : {}),
    });
    const composed = await call('compose_video', {
      template: getSample('evidence').template,
      fields: {
        ticket: 'PR #1',
        summary: 'The title changes on click',
        viewports: [
          { name: 'desktop', clipSeconds: 2, sides: [side(before, 'Before'), side(after, 'After', 'desktop-after')] },
        ],
      },
      cursorTracks: { 'desktop-after': after.cursorFile },
    });

    expect(composed.isError, JSON.stringify(composed.content).slice(0, 600)).toBeUndefined();
    const qc = (composed.structuredContent as { qc: { verified: boolean } }).qc;

    expect(qc.verified).toBe(true);
  }, 240_000);
});
