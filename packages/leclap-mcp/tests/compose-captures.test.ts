import 'reflect-metadata';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { McpConfig } from '../src/config.js';
import { runRender } from '../src/compose/renderRunner.js';
import { registerCompose } from '../src/tools/composeVideo.js';

vi.mock('../src/compose/renderRunner.js', () => ({ runRender: vi.fn() }));

const runRenderMock = vi.mocked(runRender);

type Handler = (args: Record<string, unknown>) => Promise<{ isError?: boolean; content: { text?: string }[] }>;

let outputDir: string;
let mediaDir: string;
let outside: string;
let handler: Handler;

beforeEach(async () => {
  vi.clearAllMocks();
  outputDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-cap-out-')));
  mediaDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-cap-media-')));
  outside = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-cap-else-')));
  const config: McpConfig = { outputDir, mediaDir, renderTimeoutMs: 1000 };

  registerCompose({ registerTool: (_n: string, _m: unknown, cb: Handler) => (handler = cb) } as never, config);
  runRenderMock.mockResolvedValue({
    ok: true,
    outputPath: path.join(outputDir, 'render', 'out.mp4'),
    durationSeconds: 5,
    sizeBytes: 1,
    videoCodec: 'h264',
    audioCodec: 'aac',
  } as never);
});

afterEach(async () => {
  await Promise.all([outputDir, mediaDir, outside].map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const track = { version: 1, size: [640, 360], events: [{ t: 0, x: 1, y: 2, type: 'move' }] };

const template = {
  global: {
    orientation: 'landscape',
    musicEnabled: false,
    fields: { shot: { type: 'text', default: 'none' } },
  },
  sections: [{ name: 'card', type: 'color_background', options: { duration: 2, backgroundColor: '#101014' } }],
};

async function recorded(name: string, body: string): Promise<string> {
  const dir = path.join(outputDir, 'captures', 'c1');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), body);

  return path.join(dir, name);
}

function projectConfig(): Record<string, unknown> {
  const [job] = runRenderMock.mock.calls.at(-1) ?? [];

  return (job as unknown as { projectConfig: Record<string, unknown> }).projectConfig;
}

describe('compose_video with recorded captures', () => {
  it('hands the engine the parsed track under the name the template uses', async () => {
    const file = await recorded('desktop-after.cursor.json', JSON.stringify(track));

    const result = await handler({ template, cursorTracks: { tour: file } });

    expect(result.isError).toBeUndefined();
    expect(projectConfig().cursorTracks).toEqual({ tour: track });
  });

  it('refuses a track outside the capture root, without reading it', async () => {
    const stray = path.join(outside, 'x.cursor.json');
    await fs.writeFile(stray, JSON.stringify(track));
    await recorded('keep.json', '{}');

    const result = await handler({ template, cursorTracks: { tour: stray } });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/cursorTracks "tour".*escapes the capture directory/);
    expect(runRenderMock).not.toHaveBeenCalled();
  });

  it('refuses a track that is not a pointer track', async () => {
    const file = await recorded('bad.cursor.json', JSON.stringify({ version: 9 }));

    const result = await handler({ template, cursorTracks: { tour: file } });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('cursorTracks "tour"');
  });

  it('refuses a track that is too large', async () => {
    const file = await recorded('big.cursor.json', ' '.repeat(2 * 1024 * 1024 + 1));

    const result = await handler({ template, cursorTracks: { tour: file } });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/too large/);
  });

  it('binds and trusts the capture files its fields name, and only those', async () => {
    const clip = await recorded('desktop-before.webm', 'x');

    await handler({ template, fields: { shot: clip } });

    const real = await fs.realpath(clip);

    expect(projectConfig().trustedFiles).toEqual([real]);
    expect(projectConfig().userVideoPaths).toEqual({ [clip]: real });
  });

  it('does not trust a file outside the capture root that a field names', async () => {
    const stray = path.join(outside, 'secret.mp4');
    await fs.writeFile(stray, 'x');

    await handler({ template, fields: { shot: stray } });

    expect(projectConfig()).not.toHaveProperty('trustedFiles');
    expect(projectConfig().userVideoPaths).toEqual({});
  });

  it('refuses a field that names a symlink leaving the capture root', async () => {
    await recorded('keep.json', '{}');
    const secret = path.join(outside, 'secret.mp4');
    await fs.writeFile(secret, 'x');
    const link = path.join(outputDir, 'captures', 'c1', 'link.webm');
    await fs.symlink(secret, link);

    const result = await handler({ template, fields: { shot: link } });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/escapes the capture directory/);
    expect(runRenderMock).not.toHaveBeenCalled();
  });

  it('keeps the declared field values for a template without scopes', async () => {
    await handler({ template, fields: { shot: 'abc' } });

    expect(projectConfig().fields).toEqual({ shot: 'abc' });
  });
});
