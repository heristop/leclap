import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import '@/index';
import type { TemplateDescriptor } from '@/core/types';
import { expandSectionsSafe } from '@/core/expand-sections';
import { PosterSchema } from '@/schemas/poster.schemas';
import { defaultPosterTime, firstWalkthroughSpan, posterMegabytes, renderPoster } from '@/services/poster-node';
import { ffmpegBinary } from '@/platform/ffmpeg/binary-override';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-poster-'));
const video = path.join(root, 'run.mp4');

beforeAll(() => {
  execFileSync(
    ffmpegBinary(),
    ['-y', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30:duration=2', '-pix_fmt', 'yuv420p', video],
    { stdio: 'ignore' }
  );
}, 60000);

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function section(name: string, duration: number, extra: Record<string, unknown> = {}) {
  return { name, type: 'color_background', options: { duration, backgroundColor: '#000000' }, ...extra };
}

function comparison(extra: Record<string, unknown> = {}) {
  return section('compare', 1, {
    layout: {
      type: 'comparison',
      panes: [{ source: '#112233' }, { source: '#223344' }],
      duration: 4,
      hold: { at: 1.8, for: 3 },
      ...extra,
    },
  });
}

function expanded(sections: unknown[]): TemplateDescriptor {
  const result = expandSectionsSafe({ global: { fps: 30 }, sections });

  if (!result.ok) throw new Error(result.error.message);

  return result.data as TemplateDescriptor;
}

function sizeOf(file: string): { width: number; height: number } {
  const bytes = fs.readFileSync(file);

  // VP8 lossy: frame size at bytes 26..30; VP8X: canvas at 24..30.
  const chunk = bytes.toString('ascii', 12, 16);

  if (chunk === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };

  return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
}

describe('defaultPosterTime', () => {
  it('defaults to the middle of the first hold', () => {
    // intro 4 s, fade 0.5, comparison hold { at: 1.8, for: 3 } -> 4 - 0.5 + 1.8 + 1.5 = 6.8
    const descriptor = expanded([section('intro', 4, { transition: { type: 'fade', duration: 0.5 } }), comparison()]);

    expect(defaultPosterTime(descriptor)).toBeCloseTo(6.8, 5);
  });

  it('counts the overview pass', () => {
    const descriptor = expanded([comparison({ focus: { rect: [0, 0, 100, 100], mode: 'overview-then-focus' } })]);

    // overview 4 + hold.at 1.8 + for/2 1.5
    expect(defaultPosterTime(descriptor)).toBeCloseTo(7.3, 5);
  });

  it('finds the hold of a repeated comparison after expansion', () => {
    const result = expandSectionsSafe(
      {
        global: {
          fps: 30,
          fields: {
            pages: {
              type: 'list',
              items: { type: 'object', properties: { n: { type: 'text' } } },
              default: [{ n: 'a' }, { n: 'b' }],
            },
          },
        },
        sections: [
          section('intro', 2),
          { ...comparison(), name: 'cmp_{{ page.n }}', repeat: { over: 'pages', as: 'page' } },
        ],
      },
      {}
    );

    expect(result.ok).toBe(true);
    // intro 2 s, cut, first comparison starts at 2 -> 2 + 1.8 + 1.5
    expect(defaultPosterTime(result.ok ? (result.data as TemplateDescriptor) : ({} as TemplateDescriptor))).toBeCloseTo(
      5.3,
      5
    );
  });

  it('falls back to the middle of the video without a hold', () => {
    const descriptor = expanded([section('a', 3), section('b', 5)]);

    expect(defaultPosterTime(descriptor)).toBeCloseTo(4, 5);
  });
});

function walkthrough(cues: Record<string, number> = { walkthrough: 0.5, step2: 3 }, clip = 6) {
  return section('walkthrough', clip, { cues });
}

describe('walkthrough-only video', () => {
  it('poses the poster on the first walkthrough step when no viewport compares', () => {
    const descriptor = expanded([section('intro', 4), walkthrough()]);

    // intro 4 s (cut), step at 4 + 0.5, poster one second later.
    expect(firstWalkthroughSpan(descriptor)).toEqual({ start: 4.5, end: 7 });
    expect(defaultPosterTime(descriptor)).toBeCloseTo(5.5, 5);
  });

  it('keeps the poster on the first caption before it fades out for the next step', () => {
    // The first caption fades out over the 0.3 s before step2 (1.3): the poster stays at 1.0, not 1.3.
    const descriptor = expanded([walkthrough({ walkthrough: 0.5, step2: 1.3 })]);

    expect(defaultPosterTime(descriptor)).toBeCloseTo(1, 5);
  });

  it('ends the last step where the next section starts to show', () => {
    const late = section('walkthrough', 6, {
      cues: { walkthrough: 5.2 },
      transition: { type: 'fade', duration: 0.5 },
    });
    const descriptor = expanded([late, section('outro', 3)]);

    // The fade into the outro starts at 5.5: the poster lands there, with the caption fully in (5.2 + 0.3).
    expect(firstWalkthroughSpan(descriptor)).toEqual({ start: 5.2, end: 5.5 });
    expect(defaultPosterTime(descriptor)).toBeCloseTo(5.5, 5);
  });

  it('ends the last step with the clip', () => {
    expect(firstWalkthroughSpan(expanded([walkthrough({ walkthrough: 5 })]))).toEqual({ start: 5, end: 6 });
  });

  it('still poses a compare video on its first hold', () => {
    const descriptor = expanded([walkthrough(), comparison()]);

    expect(defaultPosterTime(descriptor)).toBeCloseTo(6 + 1.8 + 1.5, 5);
  });

  it('has no walkthrough span without the cue', () => {
    expect(firstWalkthroughSpan(expanded([section('a', 3)]))).toBeUndefined();
  });
});

describe('PosterSchema', () => {
  it('accepts a time and a footer, rejects a tall footer', () => {
    expect(PosterSchema.safeParse({ at: 2.5, footer: { html: '<p>x</p>', height: 88 } }).success).toBe(true);
    expect(PosterSchema.safeParse({ at: 'compare.start + 1' }).success).toBe(true);
    expect(PosterSchema.safeParse({ footer: { html: '<p>x</p>', height: 401 } }).success).toBe(false);
  });
});

describe('renderPoster', () => {
  const plain = expanded([section('a', 2)]);

  it('writes a WebP of the frame at the requested time', async () => {
    const out = path.join(root, 'plain.webp');
    const result = await renderPoster(video, plain, { at: 1, out });

    expect(result).toEqual({ path: out, at: 1 });
    expect(fs.readFileSync(out).toString('ascii', 0, 4)).toBe('RIFF');
    expect(fs.readFileSync(out).toString('ascii', 8, 12)).toBe('WEBP');
    expect(sizeOf(out)).toEqual({ width: 1280, height: 720 });
  }, 60000);

  it('stacks an HTML footer under the frame', async () => {
    const descriptor = expanded([section('a', 2)]) as TemplateDescriptor & { global: Record<string, unknown> };

    descriptor.global.poster = {
      footer: {
        html: '<div class="bar"><span>{{ poster.name }}</span><span>{{ poster.duration }}</span></div>',
        css: '.bar { display: flex; justify-content: space-between; padding: 20px; background: #1E1E24; color: #fff; font: 32px Rubik }',
        height: 88,
      },
    };
    const out = path.join(root, 'footer.webp');

    await renderPoster(video, descriptor, { at: 1, out });

    expect(sizeOf(out)).toEqual({ width: 1280, height: 808 });
  }, 60000);

  // A published install ships no fonts and the download can fail behind a TLS-intercepting proxy: the poster is
  // still written, without the bar, and says so.
  it('writes the frame without the footer when its faces cannot be read', async () => {
    const descriptor = expanded([section('a', 2)]) as TemplateDescriptor & { global: Record<string, unknown> };

    descriptor.global.poster = {
      footer: { html: '<span>{{ poster.name }}</span>', css: 'span { font: 32px Rubik }', height: 88 },
    };
    const out = path.join(root, 'footer-no-fonts.webp');
    const result = await renderPoster(video, descriptor, { at: 1, out, loadFont: async () => null });

    expect(sizeOf(out)).toEqual({ width: 1280, height: 720 });
    expect(result.warnings).toEqual([expect.stringContaining('footer')]);
  }, 60000);

  it('resolves the theme tokens of the footer styles, as an HTML layer does', async () => {
    const descriptor = expanded([section('a', 2)]) as TemplateDescriptor & { global: Record<string, unknown> };

    descriptor.global.theme = { colors: { bg: '#ffffff', fg: '#121212', muted: '#454545' } };
    descriptor.global.poster = {
      footer: {
        html: '<div class="bar"><span>{{ poster.name }}</span></div>',
        css: '.bar { height: 88px; background-color: $color.bg; border-top: 2px solid $color.muted; color: $color.fg; font: 24px Rubik }',
        height: 88,
      },
    };
    const out = path.join(root, 'themed.webp');

    await renderPoster(video, descriptor, { at: 1, out });

    expect(sizeOf(out)).toEqual({ width: 1280, height: 808 });
  }, 60000);

  // The footer of a project that brings its own face (global.fonts) is set in it, as its HTML layers are: the
  // face is read from the font directories, like a render reads it.
  it('draws the footer in a face the template declares, read from the font directories', async () => {
    const fonts = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../leclap-creative-kit/src/library/fonts'
    );
    const bar = (family: string) => {
      const descriptor = expanded([section('a', 2)]) as TemplateDescriptor & { global: Record<string, unknown> };

      descriptor.global.fonts = [{ family: 'Brand', src: 'Anton.ttf' }];
      descriptor.global.poster = {
        footer: {
          html: '<div class="bar">Play the evidence video</div>',
          css: `.bar { width: 1280px; height: 88px; padding: 20px; background-color: #ffffff; color: #000000; font: 40px ${family} }`,
          height: 88,
        },
      };

      return descriptor;
    };
    const ink = (file: string) =>
      execFileSync(ffmpegBinary(), [
        '-v',
        'error',
        '-i',
        file,
        '-vf',
        'crop=600:88:0:720,format=gray',
        '-f',
        'rawvideo',
        '-',
      ]).reduce((dark, value) => dark + (value < 128 ? 1 : 0), 0);
    const declared = path.join(root, 'declared.webp');
    const bundled = path.join(root, 'bundled.webp');
    const fallback = path.join(root, 'fallback.webp');

    await renderPoster(video, bar('Brand'), { at: 1, out: declared, fontDirs: [fonts] });
    await renderPoster(video, bar('Anton'), { at: 1, out: bundled });
    await renderPoster(video, bar('Rubik'), { at: 1, out: fallback });

    expect(Math.abs(ink(declared) - ink(bundled))).toBeLessThan(ink(bundled) * 0.02);
    expect(Math.abs(ink(declared) - ink(fallback))).toBeGreaterThan(ink(bundled) * 0.1);
  }, 60000);

  it('skips a zero-height footer', async () => {
    const descriptor = expanded([section('a', 2)]) as TemplateDescriptor & { global: Record<string, unknown> };

    descriptor.global.poster = { footer: { html: '<p>x</p>', height: 0 } };
    const out = path.join(root, 'zero.webp');

    await renderPoster(video, descriptor, { at: 1, out });

    expect(sizeOf(out)).toEqual({ width: 1280, height: 720 });
  }, 60000);

  it('writes the size in megabytes of 1 000 000 bytes, as the MB the bar prints', () => {
    expect(posterMegabytes(1_365_465)).toBe('1.4');
    expect(posterMegabytes(999_999)).toBe('1.0');
  });

  it('treats a hostile file name as text, never markup', async () => {
    const hostile = path.join(root, '<img src=x onerror=1>&"q".mp4');

    fs.copyFileSync(video, hostile);
    const descriptor = expanded([section('a', 2)]) as TemplateDescriptor & { global: Record<string, unknown> };

    descriptor.global.poster = { footer: { html: '<p>{{ poster.name }} {{ poster.megabytes }}</p>', height: 60 } };
    const out = path.join(root, 'hostile.webp');

    await renderPoster(hostile, descriptor, { at: 0.5, out });

    expect(sizeOf(out)).toEqual({ width: 1280, height: 780 });
  }, 60000);

  it('clamps a time past the end to the last frame and warns', async () => {
    const out = path.join(root, 'late.webp');
    const result = await renderPoster(video, plain, { at: 99, out });

    expect(result.at).toBeLessThan(2);
    expect(result.at).toBeGreaterThan(1.9);
    expect((result as { warnings?: string[] }).warnings?.[0]).toMatch(/past the end/);
    expect(fs.statSync(out).size).toBeGreaterThan(0);
  }, 60000);

  it('writes a frame, not an empty file, when the last frame falls between milliseconds', async () => {
    const out = path.join(root, 'ragged.webp');
    const short = path.join(root, 'short.mp4');

    // One second at 30 fps: the last frame sits at 0.9667 s, which 3 decimals round UP to a seek past it.
    execFileSync(
      ffmpegBinary(),
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=320x240:rate=30:duration=1',
        '-f',
        'lavfi',
        '-i',
        'anullsrc',
        '-t',
        '1',
        '-shortest',
        '-c:a',
        'aac',
        '-pix_fmt',
        'yuv420p',
        short,
      ],
      { stdio: 'ignore' }
    );
    const result = await renderPoster(short, plain, { at: 99, out });

    expect(result.at * 1000).toBe(Math.floor(result.at * 1000));
    expect(fs.statSync(out).size).toBeGreaterThan(0);
  }, 60000);

  it('uses global.poster.at, then the default time, when no time is given', async () => {
    const descriptor = expanded([section('a', 2)]) as TemplateDescriptor & { global: Record<string, unknown> };

    descriptor.global.poster = { at: 0.5 };

    expect((await renderPoster(video, descriptor, { out: path.join(root, 'cfg.webp') })).at).toBeCloseTo(0.5, 5);
    expect((await renderPoster(video, plain, { out: path.join(root, 'mid.webp') })).at).toBeCloseTo(1, 5);
  }, 60000);

  it('fails with poster_webp_unavailable when FFmpeg has no WebP encoder', async () => {
    const fake = path.join(root, 'fake-ffmpeg.sh');

    fs.writeFileSync(fake, `#!/bin/sh\necho "Unknown encoder 'libwebp'" >&2\nexit 1\n`, { mode: 0o755 });
    const previous = process.env.LECLAP_FFMPEG_PATH;

    process.env.LECLAP_FFMPEG_PATH = fake;

    try {
      await expect(renderPoster(video, plain, { at: 1, out: path.join(root, 'no.webp') })).rejects.toMatchObject({
        code: 'poster_webp_unavailable',
        hint: expect.stringContaining('libwebp'),
      });
    } finally {
      Reflect.deleteProperty(process.env, 'LECLAP_FFMPEG_PATH');

      if (previous !== undefined) process.env.LECLAP_FFMPEG_PATH = previous;
    }
  }, 60000);
});

describe('poster colours', () => {
  // The middle pixel of a WebP, decoded as WebP is (BT.601).
  function middle(file: string): number[] {
    const raw = execFileSync(ffmpegBinary(), [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      'crop=2:2,scale=in_color_matrix=bt601,format=rgb24',
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-',
    ]);

    return [raw[0], raw[1], raw[2]];
  }

  it('keeps the colours of a BT.709 render without a footer', async () => {
    const pink = path.join(root, 'pink.mp4');
    execFileSync(
      ffmpegBinary(),
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=0xf96f99:s=320x180:d=1,format=rgb24',
        '-vf',
        'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-colorspace',
        'bt709',
        pink,
      ],
      { stdio: 'ignore' }
    );
    const out = path.join(root, 'pink.webp');
    const descriptor = expanded([section('a', 1)]);

    await renderPoster(pink, descriptor, { at: 0.5, out });

    const drift = middle(out).map((channel, index) => Math.abs(channel - [0xf9, 0x6f, 0x99][index]));

    // The BT.601 mismatch this guards against drifted 12 to 18 levels (#ed5d99); lossy WebP on different FFmpeg
    // builds lands within 2 to 6 of the authored colour.
    expect(Math.max(...drift)).toBeLessThan(10);
  }, 60000);
});
