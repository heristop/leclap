import 'reflect-metadata';
import { container } from 'tsyringe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as htmlRasteriser from '@/platform/html/html-rasteriser-browser';
import type { HtmlWasm } from '@/core/html/html-engine';
import { expandSectionsSafe } from '@/core/expand-sections';
import { encodeArgs } from '@/core/poster/poster-plan';
import type { TemplateDescriptor } from '@/core/types';
import { renderPosterInBrowser } from '@/platform/poster/poster-browser';

const OUTPUT = '/tmp/build/output.mp4';
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

class FakeFilesystem {
  files = new Map<string, Uint8Array>([[OUTPUT, new Uint8Array(2_500_000)]]);
  stat = async (path: string) => this.files.has(path);
  readFile = async (path: string) => {
    const data = this.files.get(path);

    if (!data) throw new Error(`no file ${path}`);

    return data;
  };
  writeFile = async (path: string, data: Uint8Array) => {
    this.files.set(path, data);
  };
  unlink = async (path: string) => {
    this.files.delete(path);
  };
}

class FakeFFmpeg {
  commands: string[] = [];
  fail?: Error;
  empty = false;

  constructor(
    private readonly filesystem: FakeFilesystem,
    private readonly duration: number | null = 10
  ) {}

  getInfos = async () => ({ duration: this.duration, videoCodec: 'h264', audioCodec: null, sampleRate: null });

  execute = async (command: string) => {
    this.commands.push(command);

    if (this.fail) throw this.fail;

    await this.filesystem.writeFile(command.split(' ').at(-1) as string, this.empty ? new Uint8Array(0) : WEBP);

    return { rc: 0 };
  };
}

function descriptor(global: Record<string, unknown> = {}): TemplateDescriptor {
  const result = expandSectionsSafe({
    global: { fps: 30, ...global },
    sections: [{ name: 'a', type: 'color_background', options: { duration: 10, backgroundColor: '#000000' } }],
  });

  if (!result.ok) throw new Error(result.error.message);

  return result.data as TemplateDescriptor;
}

const FOOTER = { html: '<div>{{ poster.name }}</div>', css: 'div { font: 24px Rubik }', height: 88 };

let filesystem: FakeFilesystem;
let ffmpeg: FakeFFmpeg;

beforeEach(() => {
  filesystem = new FakeFilesystem();
  ffmpeg = new FakeFFmpeg(filesystem);
  container.registerInstance('filesystemAdapter', filesystem);
  container.registerInstance('ffmpegAdapter', ffmpeg);
});

afterEach(() => {
  vi.restoreAllMocks();
  container.reset();
});

describe('renderPosterInBrowser', () => {
  it('runs the same arguments as Node', async () => {
    const result = await renderPosterInBrowser(OUTPUT, descriptor(), { at: 4, name: 'run.mp4' });

    expect(ffmpeg.commands).toHaveLength(1);
    expect(ffmpeg.commands[0]).toBe(encodeArgs(OUTPUT, 4, ffmpeg.commands[0].split(' ').at(-1) as string).join(' '));
    expect(result.at).toBe(4);
    expect(result.warnings).toBeUndefined();
  });

  it('returns the bytes of the WebP and removes the scratch files', async () => {
    const result = await renderPosterInBrowser(OUTPUT, descriptor(), { at: 4, name: 'run.mp4' });

    expect(result.bytes).toEqual(WEBP);
    expect([...filesystem.files.keys()]).toEqual([OUTPUT]);
  });

  it('lands on the middle of a plain template', async () => {
    const result = await renderPosterInBrowser(OUTPUT, descriptor(), { name: 'run.mp4' });

    expect(result.at).toBe(5);
  });

  it('falls back to the template duration when the probe has none', async () => {
    container.registerInstance('ffmpegAdapter', new FakeFFmpeg(filesystem, null));

    const result = await renderPosterInBrowser(OUTPUT, descriptor(), { at: 999, name: 'run.mp4' });

    expect(result.at).toBe(9.966);
  });

  it('clamps past the end with the Node warning', async () => {
    const result = await renderPosterInBrowser(OUTPUT, descriptor(), { at: 999, name: 'run.mp4' });

    expect(result.at).toBe(9.966);
    expect(result.warnings).toEqual(['poster time 999s is past the end of the video (10.00s): using the last frame']);
    expect(ffmpeg.commands[0]).toContain('-ss 9.966');
  });

  it('drops the footer when a font cannot be read, with the Node warning', async () => {
    const result = await renderPosterInBrowser(OUTPUT, descriptor({ poster: { footer: FOOTER } }), {
      at: 4,
      name: 'run.mp4',
      loadHtmlWasm: async () => ({}) as HtmlWasm,
      loadFont: async () => null,
    });

    expect(ffmpeg.commands[0]).not.toContain('overlay');
    expect(result.warnings).toEqual([
      'a font of the poster footer could not be read (no network or font cache): the poster has no footer',
    ]);
    expect(result.bytes).toEqual(WEBP);
  });

  describe('with a footer', () => {
    const rasterised: number[] = [];
    // A one-pixel-wide stub for the rasteriser's WebAssembly: the footer strip is a fixed PNG.
    const fakeWasm = (async () => ({ stub: true })) as unknown as () => Promise<HtmlWasm>;

    beforeEach(() => {
      rasterised.length = 0;
      vi.spyOn(htmlRasteriser, 'createBrowserHtmlRasteriser').mockImplementation(
        () =>
          ({
            render: async ({ width }: { width: number }) => {
              rasterised.push(width);

              return { png: new Uint8Array([137, 80, 78, 71]) };
            },
          }) as never
      );
    });

    it('stacks the footer under the frame at the width of a landscape canvas', async () => {
      const result = await renderPosterInBrowser(OUTPUT, descriptor({ poster: { footer: FOOTER } }), {
        at: 4,
        name: 'run.mp4',
        sizeBytes: 2_500_000,
        loadHtmlWasm: fakeWasm,
        loadFont: async () => new Uint8Array([1]),
      });

      expect(ffmpeg.commands[0]).toContain('overlay');
      expect(ffmpeg.commands[0]).toContain('footer.png');
      expect(rasterised).toEqual([1280]);
      expect(result.warnings).toBeUndefined();
    });

    it('follows a portrait canvas for the footer width', async () => {
      await renderPosterInBrowser(OUTPUT, descriptor({ poster: { footer: FOOTER }, orientation: 'portrait' }), {
        at: 4,
        name: 'run.mp4',
        sizeBytes: 2_500_000,
        loadHtmlWasm: fakeWasm,
        loadFont: async () => new Uint8Array([1]),
      });

      expect(rasterised).toEqual([720]);
      expect(ffmpeg.commands[0]).toContain('overlay');
    });
  });

  it('reads the size back from the filesystem when sizeBytes is absent', async () => {
    const reads: string[] = [];
    const read = filesystem.readFile;
    filesystem.readFile = async (path: string) => {
      reads.push(path);

      return read(path);
    };
    vi.spyOn(htmlRasteriser, 'createBrowserHtmlRasteriser').mockImplementation(
      () => ({ render: async () => ({ png: new Uint8Array([1]) }) }) as never
    );

    await renderPosterInBrowser(OUTPUT, descriptor({ poster: { footer: FOOTER } }), {
      at: 4,
      name: 'run.mp4',
      loadHtmlWasm: (async () => ({})) as never,
      loadFont: async () => new Uint8Array([1]),
    });

    expect(reads).toContain(OUTPUT);
  });

  it('does not read the video when sizeBytes is given', async () => {
    const reads: string[] = [];
    const read = filesystem.readFile;
    filesystem.readFile = async (path: string) => {
      reads.push(path);

      return read(path);
    };
    vi.spyOn(htmlRasteriser, 'createBrowserHtmlRasteriser').mockImplementation(
      () => ({ render: async () => ({ png: new Uint8Array([1]) }) }) as never
    );

    await renderPosterInBrowser(OUTPUT, descriptor({ poster: { footer: FOOTER } }), {
      at: 4,
      name: 'run.mp4',
      sizeBytes: 5,
      loadHtmlWasm: (async () => ({})) as never,
      loadFont: async () => new Uint8Array([1]),
    });

    expect(reads).not.toContain(OUTPUT);
  });

  it('uses a scratch folder of its own for each call', async () => {
    // The same millisecond for both calls: only the counter can tell the scratch folders apart.
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);

    const seen: string[] = [];
    ffmpeg.execute = async (command: string) => {
      seen.push(command.split(' ').at(-1) as string);
      await filesystem.writeFile(seen.at(-1) as string, WEBP);

      return { rc: 0 };
    };

    await Promise.all([
      renderPosterInBrowser(OUTPUT, descriptor(), { at: 4, name: 'a.mp4' }),
      renderPosterInBrowser(OUTPUT, descriptor(), { at: 4, name: 'b.mp4' }),
    ]);

    expect(new Set(seen).size).toBe(2);
  });

  it('drops the footer when no loadHtmlWasm is given, naming it', async () => {
    const result = await renderPosterInBrowser(OUTPUT, descriptor({ poster: { footer: FOOTER } }), {
      at: 4,
      name: 'run.mp4',
    });

    expect(ffmpeg.commands[0]).not.toContain('overlay');
    expect(result.warnings?.[0]).toContain('loadHtmlWasm');
  });

  it('names the core when it has no WebP encoder', async () => {
    ffmpeg.fail = new Error("FFmpeg WebAssembly command failed\nUnknown encoder 'libwebp'");

    await expect(renderPosterInBrowser(OUTPUT, descriptor(), { at: 4, name: 'run.mp4' })).rejects.toMatchObject({
      name: 'PosterError',
      code: 'poster_webp_unavailable',
      hint: expect.stringContaining('serve @ffmpeg/core 0.12.10'),
    });
    expect([...filesystem.files.keys()]).toEqual([OUTPUT]);
  });

  it('fails on an empty frame', async () => {
    ffmpeg.empty = true;

    await expect(renderPosterInBrowser(OUTPUT, descriptor(), { at: 4, name: 'run.mp4' })).rejects.toMatchObject({
      code: 'poster_failed',
      message: 'the poster could not be encoded: ffmpeg wrote no frame',
    });
  });
});
