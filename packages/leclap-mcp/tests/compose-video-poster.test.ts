import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// compose_video `poster`, through the built server: the render worker writes the WebP after the compile, it
// survives the render dir's pruning, and it follows outputBaseName. Real FFmpeg, so it is skipped without one.

const packageDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const workDir = path.join(packageDir, '.vitest', `compose-poster-${process.pid}`);

function hasWebp(): boolean {
  try {
    return execFileSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).includes('libwebp');
  } catch {
    return false;
  }
}

const reason = hasWebp() ? undefined : 'ffmpeg with libwebp is not on PATH';

if (reason) console.warn(`[compose-video-poster] SKIPPED: ${reason}`);

type Called = { isError?: boolean; content: { text?: string }[]; structuredContent?: Record<string, any> };

const section = (name: string, duration: number, extra: Record<string, unknown> = {}) => ({
  name,
  type: 'color_background',
  options: { duration, backgroundColor: '#224466' },
  ...extra,
});

const BEFORE = path.join(workDir, 'media', 'before.mp4');
const AFTER = path.join(workDir, 'media', 'after.mp4');

const tiny = { global: { orientation: 'landscape' }, sections: [section('only', 1)] };

// The comparison (and its hold) lives in a partial: the poster must read the moment from the expanded template.
const fromPartial = {
  global: { orientation: 'landscape' },
  partials: [
    {
      id: 'cmp',
      sections: [
        section('compare', 1, {
          layout: {
            type: 'comparison',
            panes: [{ source: BEFORE }, { source: AFTER }],
            duration: 4,
            hold: { at: 1.8, for: 3 },
          },
        }),
      ],
    },
  ],
  sections: [section('intro', 6), { type: 'partial', ref: 'cmp' }, section('outro', 0.5)],
};

describe.skipIf(reason !== undefined)('compose_video poster', () => {
  let client: Client;

  beforeAll(async () => {
    await fs.mkdir(path.join(workDir, 'out'), { recursive: true });
    await fs.mkdir(path.join(workDir, 'media'), { recursive: true });
    for (const [file, color] of [
      [BEFORE, 'red'],
      [AFTER, 'blue'],
    ]) {
      execFileSync(
        'ffmpeg',
        ['-y', '-f', 'lavfi', '-i', `color=c=${color}:s=320x240:r=30:d=3`, '-pix_fmt', 'yuv420p', file],
        { stdio: 'ignore' }
      );
    }
    execFileSync('npx', ['tsdown'], { cwd: packageDir, stdio: 'ignore' });
    client = new Client({ name: 'compose-poster', version: '0.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: 'node',
        args: [path.join(packageDir, 'dist', 'index.js')],
        env: {
          ...(process.env as Record<string, string>),
          LECLAP_MCP_OUTPUT_DIR: path.join(workDir, 'out'),
          LECLAP_MCP_MEDIA_DIR: path.join(workDir, 'media'),
        },
      })
    );
  }, 120_000);

  afterAll(async () => {
    await client.close();
    await fs.rm(workDir, { recursive: true, force: true });
  });

  async function compose(args: Record<string, unknown>): Promise<{ structuredContent: Record<string, any> }> {
    const result = (await client.callTool(
      { name: 'compose_video', arguments: args },
      { timeout: 170_000 }
    )) as unknown as Called;

    expect(result.isError, JSON.stringify(result.content).slice(0, 600)).toBeUndefined();

    return { structuredContent: result.structuredContent ?? {} };
  }

  async function head(file: string): Promise<string> {
    const bytes = await fs.readFile(file);

    return `${bytes.toString('ascii', 0, 4)}|${bytes.toString('ascii', 8, 12)}`;
  }

  it('writes a WebP beside the video and keeps it through pruning', async () => {
    const { structuredContent } = await compose({ template: tiny, poster: true });
    const posterPath = structuredContent.posterPath as string;

    expect(posterPath.endsWith('.webp')).toBe(true);
    expect(path.dirname(posterPath)).toBe(path.dirname(structuredContent.outputPath));
    expect(await head(posterPath)).toBe('RIFF|WEBP');
    expect(structuredContent).not.toHaveProperty('posterWarnings');
  }, 200_000);

  it('writes none unless asked', async () => {
    const { structuredContent } = await compose({ template: tiny });

    expect(structuredContent).not.toHaveProperty('posterPath');
  }, 200_000);

  it('renames the poster with outputBaseName', async () => {
    const { structuredContent } = await compose({ template: tiny, poster: true, outputBaseName: 'demo' });

    expect((structuredContent.outputPath as string).endsWith('demo.mp4')).toBe(true);
    expect((structuredContent.posterPath as string).endsWith('demo.webp')).toBe(true);
    expect(await head(structuredContent.posterPath as string)).toBe('RIFF|WEBP');
  }, 200_000);

  it('writes the poster at the last frame and warns when the moment is past the end', async () => {
    const { structuredContent } = await compose({ template: tiny, poster: 999 });

    expect((await fs.stat(structuredContent.posterPath as string)).size).toBeGreaterThan(0);
    expect(await head(structuredContent.posterPath as string)).toBe('RIFF|WEBP');
    expect((structuredContent.posterWarnings as string[]).join(' ')).toMatch(/clamp|past the end|last frame/i);
    expect(structuredContent.posterAt).toBeLessThan(2);
  }, 200_000);

  it('reads the moment from the expanded template', async () => {
    const { structuredContent } = await compose({ template: fromPartial, poster: true });
    const duration = structuredContent.durationSeconds as number;

    // The middle of the video would be before the comparison even starts (the 6 s intro); the hold is after it.
    expect(structuredContent.posterAt).toBeGreaterThan(6);
    expect(structuredContent.posterAt).toBeGreaterThan(duration / 2);
  }, 200_000);
});
