import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import { CURSOR_IMAGE_BYTES, cursorImageRefusals, imageSize, loadCursorImages } from '../src/cursor-images';
import { bindChecked } from '../src/render-args';

// #260: a project brings its own cursor image (`cursor.skin: { image, hotspot }`). The CLI reads it as it reads a pointer
// track: from inside the project only, a regular file, bounded in bytes and in pixels, a PNG or a WebP by its header,
// reads it once and checks those bytes, and hands the engine a plain-named copy of them, its size and its type, under
// the very string the content or the project file wrote.

const TRACK = { version: 1, size: [64, 64], events: [{ t: 0.1, x: 1, y: 1, type: 'move' }] };
const template = { global: { fields: {} }, sections: [] } as unknown as TemplateDescriptor;

function png(width: number, height: number): Buffer {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8);
  head.write('IHDR', 12, 'latin1');
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  head[24] = 8;
  head[25] = 6;

  return head;
}

// A PNG chunk: length, type, data, and a CRC the sniff never checks (FFmpeg's decoder does).
function pngChunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');

  return Buffer.concat([head, data, Buffer.alloc(4)]);
}

// A whole PNG as the sniff walks it: the IHDR head, then `chunks`, then IDAT and IEND.
function pngWith(width: number, height: number, chunks: Buffer[] = []): Buffer {
  return Buffer.concat([png(width, height), ...chunks, pngChunk('IDAT', Buffer.alloc(4)), pngChunk('IEND')]);
}

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(body.length, 4);

  return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]);
}

// A WebP of several chunks: RIFF, its size, WEBP, then the chunks in order.
function riffOf(...chunks: Buffer[]): Buffer {
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(4 + body.length, 4);
  head.write('WEBP', 8, 'latin1');

  return Buffer.concat([head, body]);
}

// The body of a VP8L chunk of that size, and of a VP8X chunk with that canvas.
function vp8l(width: number, height: number): Buffer {
  return webpLossless(width, height).subarray(20);
}

function vp8x(width: number, height: number, flags = 0): Buffer {
  return webpExtended(width, height, flags).subarray(20);
}

function riff(chunk: string, body: Buffer): Buffer {
  const head = Buffer.alloc(20);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(12 + body.length, 4);
  head.write('WEBP', 8, 'latin1');
  head.write(chunk, 12, 'latin1');
  head.writeUInt32LE(body.length, 16);

  return Buffer.concat([head, body]);
}

// VP8L: a signature byte, then 14 bits of width - 1 and 14 bits of height - 1, little-endian.
function webpLossless(width: number, height: number): Buffer {
  const bits = (width - 1) | ((height - 1) << 14);
  const body = Buffer.alloc(10);
  body[0] = 0x2f;
  body.writeUInt32LE(bits >>> 0, 1);

  return riff('VP8L', body);
}

// VP8X: flags, three reserved bytes, then 24 bits of canvas width - 1 and of height - 1.
function webpExtended(width: number, height: number, flags = 0): Buffer {
  const body = Buffer.alloc(10);
  body[0] = flags;
  body.writeUIntLE(width - 1, 4, 3);
  body.writeUIntLE(height - 1, 7, 3);

  return riff('VP8X', body);
}

// VP8 (lossy): a frame tag, the start code 9d 01 2a, then 14 bits of width and of height.
function webpLossy(width: number, height: number): Buffer {
  const body = Buffer.alloc(10);
  body.set([0x9d, 0x01, 0x2a], 3);
  body.writeUInt16LE(width, 6);
  body.writeUInt16LE(height, 8);

  return riff('VP8 ', body);
}

describe('cursor images', () => {
  let tmp: string;
  let root: string;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'cursor-images-')));
    root = path.join(tmp, 'project');
    await fs.mkdir(path.join(root, 'raw'), { recursive: true });
    await fs.writeFile(path.join(root, 'raw', 'a.cursor.json'), JSON.stringify(TRACK));
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const content = (skin?: unknown) => ({
    ...(skin === undefined ? {} : { cursor: { skin } }),
    viewports: [{ name: 'desktop', sides: [{ capture: 'x.webm', cursor: 'raw/a.cursor.json' }] }],
  });

  it('reads the size and type of a PNG and of the three WebP forms from their bytes', () => {
    expect(imageSize(pngWith(64, 48))).toEqual({ width: 64, height: 48, type: 'png' });
    expect(imageSize(webpLossless(300, 2))).toEqual({ width: 300, height: 2, type: 'webp' });
    expect(imageSize(riffOf(chunk('VP8X', vp8x(512, 100)), chunk('VP8L', vp8l(512, 100))))).toEqual({
      width: 512,
      height: 100,
      type: 'webp',
    });
    expect(imageSize(webpLossy(40, 41))).toEqual({ width: 40, height: 41, type: 'webp' });
  });

  it('refuses an SVG, a GIF, a JPEG, an animated WebP and a truncated header', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');

    for (const head of [
      svg,
      Buffer.from('GIF89a\u000a\u0000\u000a\u0000'),
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      riffOf(chunk('VP8X', vp8x(32, 32, 0x02)), chunk('VP8L', vp8l(32, 32))),
      png(64, 48).subarray(0, 20),
    ]) {
      expect(imageSize(head)).toBeNull();
    }
  });

  it('refuses a WebP whose VP8X canvas disagrees with its bitstream: FFmpeg decodes the bitstream size', () => {
    // The review's lie.webp: a 16 px canvas around a 4000 px lossless bitstream.
    expect(imageSize(riffOf(chunk('VP8X', vp8x(16, 16)), chunk('VP8L', vp8l(4000, 4000))))).toBeNull();
    expect(
      imageSize(
        riffOf(
          chunk('VP8X', vp8x(16, 16)),
          chunk('ALPH', Buffer.alloc(3)),
          chunk('VP8 ', webpLossy(17, 16).subarray(20))
        )
      )
    ).toBeNull();
    // A canvas with no bitstream chunk at all.
    expect(imageSize(riffOf(chunk('VP8X', vp8x(16, 16)), chunk('EXIF', Buffer.alloc(6))))).toBeNull();
    // The alpha chunk before the bitstream is walked over.
    expect(
      imageSize(
        riffOf(
          chunk('VP8X', vp8x(16, 16, 0x10)),
          chunk('ALPH', Buffer.alloc(3)),
          chunk('VP8 ', webpLossy(16, 16).subarray(20))
        )
      )
    ).toEqual({ width: 16, height: 16, type: 'webp' });
  });

  it('refuses an animated PNG and an animated WebP without its flag', () => {
    expect(imageSize(pngWith(32, 32, [pngChunk('acTL', Buffer.alloc(8))]))).toBeNull();
    // The review's anim-noflag.webp: ANIM and ANMF chunks, the VP8X animation bit cleared.
    expect(
      imageSize(riffOf(chunk('VP8X', vp8x(32, 32)), chunk('ANIM', Buffer.alloc(6)), chunk('ANMF', Buffer.alloc(16))))
    ).toBeNull();
    expect(
      imageSize(riffOf(chunk('VP8X', vp8x(32, 32)), chunk('VP8L', vp8l(32, 32)), chunk('ANMF', Buffer.alloc(16))))
    ).toBeNull();
    // A chunk past an acTL after the image data is not an animation: FFmpeg's apng demuxer is never picked.
    expect(imageSize(Buffer.concat([pngWith(8, 8), pngChunk('tEXt', Buffer.from('a'))]))).toEqual({
      width: 8,
      height: 8,
      type: 'png',
    });
  });

  it('loads the content image under the string it wrote: a plain-named copy of the bytes it checked', async () => {
    await fs.mkdir(path.join(root, 'cursors'));
    const file = path.join(root, 'cursors', 'pen.png');
    const bytes = pngWith(64, 64);
    await fs.writeFile(file, bytes);

    const { images, refusals } = await loadCursorImages(
      content({ image: 'cursors/pen.png', hotspot: [2, 2] }),
      root,
      root
    );
    const image = images['cursors/pen.png'];

    expect(refusals).toEqual([]);
    expect(image).toMatchObject({ width: 64, height: 64, type: 'png' });
    expect(path.basename(image.path)).toMatch(/^cursor-[0-9a-f]{8}\.png$/);
    expect(await fs.readFile(image.path)).toEqual(bytes);
  });

  it('hands FFmpeg a plain-named copy of a `%d` file, never the sequence beside it', async () => {
    const vetted = pngWith(16, 16);
    await fs.writeFile(path.join(root, 'cur%d.png'), vetted);
    await fs.writeFile(path.join(tmp, 'big.png'), pngWith(4000, 4000));
    await fs.symlink(path.join(tmp, 'big.png'), path.join(root, 'cur0.png'));

    const image = (await loadCursorImages(content({ image: 'cur%d.png', hotspot: [0, 0] }), root, root)).images[
      'cur%d.png'
    ];

    expect(path.basename(image.path)).toMatch(/^cursor-[0-9a-f]{8}\.png$/);
    expect(image.path).not.toContain('%');
    expect(await fs.readFile(image.path)).toEqual(vetted);
  });

  it('refuses a FIFO without waiting on it', async () => {
    const fifo = path.join(root, 'pipe.png');
    execFileSync('mkfifo', [fifo]);

    const refusals = await cursorImageRefusals(content({ image: 'pipe.png', hotspot: [0, 0] }), root, root);

    expect(refusals).toEqual([expect.objectContaining({ message: expect.stringMatching(/is not a regular file/) })]);
  });

  it('reads the project file image against the project root, and the content image wins over it', async () => {
    await fs.mkdir(path.join(root, 'assets'));
    await fs.writeFile(path.join(root, 'assets', 'house.webp'), webpLossless(32, 32));
    await fs.writeFile(path.join(root, 'raw', 'own.png'), pngWith(16, 16));
    const project = { evidence: { cursor: { skin: { image: 'assets/house.webp', hotspot: [0, 0] } } } };
    const base = path.join(root, 'raw');

    expect(Object.keys((await loadCursorImages(content(), root, base, project)).images)).toEqual(['assets/house.webp']);
    expect(
      Object.keys((await loadCursorImages(content({ image: 'own.png', hotspot: [0, 0] }), root, base, project)).images)
    ).toEqual(['own.png']);
    expect((await loadCursorImages(content('hand'), root, base, project)).images).toEqual({});
  });

  it('reads nothing for a built-in skin, or when no side names a track', async () => {
    expect(await loadCursorImages(content('hand'), root, root)).toEqual({ images: {}, refusals: [] });
    expect(
      await loadCursorImages({ cursor: { skin: { image: 'missing.png', hotspot: [0, 0] } }, viewports: [] }, root, root)
    ).toEqual({ images: {}, refusals: [] });
  });

  it('reads no image when every viewport hides its cursor, or draws a built-in skin of its own', async () => {
    const skin = { image: 'missing.png', hotspot: [0, 0] };
    const project = { evidence: { cursor: { skin } } };
    const side = { capture: 'x.webm', cursor: 'raw/a.cursor.json' };
    const viewports = (...cursors: unknown[]) => ({
      viewports: cursors.map((cursor, i) => ({ name: `v${i}`, cursor, sides: [side, side] })),
    });
    const none = { images: {}, refusals: [] };

    expect(await loadCursorImages(viewports({ visible: 'off' }, { visible: 'off' }), root, root, project)).toEqual(
      none
    );
    expect(await loadCursorImages(viewports({ skin: 'hand' }, { skin: 'dot' }), root, root, project)).toEqual(none);
    expect(await loadCursorImages(viewports({ skin: 'hand' }, { visible: 'off' }), root, root, project)).toEqual(none);
    // One viewport still draws the house skin: its image is read (and refused, missing).
    expect(
      (await loadCursorImages(viewports({ skin: 'hand' }, {}), root, root, project)).refusals.map((r) => r.path)
    ).toEqual(['evidence.cursor.skin.image']);
  });

  it('refuses an image outside the project, through a link or not, with the message of a missing one', async () => {
    await fs.writeFile(path.join(tmp, 'outside.png'), png(8, 8));
    await fs.symlink(tmp, path.join(root, 'up'));

    for (const image of ['../outside.png', path.join(tmp, 'outside.png'), 'up/outside.png', 'missing.png']) {
      const refusals = await cursorImageRefusals(content({ image, hotspot: [0, 0] }), root, root);

      expect(refusals).toEqual([
        {
          path: 'cursor.skin.image',
          code: 'cursor_skin_unreadable',
          message: `${path.resolve(root, image)} does not exist inside the project (${root})`,
        },
      ]);
    }
  });

  it('refuses a URL, a folder, a file past the byte cap, a non-raster file and an image past 512 px', async () => {
    await fs.mkdir(path.join(root, 'folder.png'));
    await fs.writeFile(path.join(root, 'big.png'), Buffer.concat([png(8, 8), Buffer.alloc(CURSOR_IMAGE_BYTES)]));
    await fs.writeFile(path.join(root, 'pen.svg.png'), '<svg/>');
    await fs.writeFile(path.join(root, 'huge.png'), pngWith(513, 8));
    await fs.writeFile(path.join(root, 'empty.png'), pngWith(0, 8));
    const messages = async (image: string) =>
      (await cursorImageRefusals(content({ image, hotspot: [0, 0] }), root, root)).map((refusal) => refusal.message);

    expect(await messages('https://example.com/pen.png')).toEqual([
      expect.stringMatching(/a file inside the project, not a URL/),
    ]);
    expect(await messages('folder.png')).toEqual([expect.stringMatching(/is not a regular file/)]);
    expect(await messages('big.png')).toEqual([expect.stringMatching(/too large for a cursor image/)]);
    expect(await messages('pen.svg.png')).toEqual([expect.stringMatching(/is not a PNG or a still WebP/)]);
    expect(await messages('huge.png')).toEqual([expect.stringMatching(/513x8, more than 512 px a side/)]);
    expect(await messages('empty.png')).toEqual([expect.stringMatching(/0x8: an image needs at least 1 px a side/)]);
  });

  it('binds the image for the render: its checked copy trusted and handed over as cursorImages', async () => {
    await fs.writeFile(path.join(root, 'pen.png'), pngWith(32, 32));
    const fields = content({ image: 'pen.png', hotspot: [0, 0] });
    const bound = (await bindChecked({ fields }, template, { root, base: root })) as {
      cursorImages?: Record<string, { path: string }>;
      trustedFiles?: string[];
    };
    const copy = bound.cursorImages?.['pen.png'].path as string;

    expect(bound.cursorImages).toEqual({ 'pen.png': { path: copy, width: 32, height: 32, type: 'png' } });
    expect(path.basename(copy)).toMatch(/^cursor-[0-9a-f]{8}\.png$/);
    expect(bound.trustedFiles).toContain(copy);
    expect(bound.trustedFiles).not.toContain(path.join(root, 'pen.png'));
    await expect(
      bindChecked({ fields: content({ image: 'missing.png', hotspot: [0, 0] }) }, template, { root, base: root })
    ).rejects.toThrow(/cursor\.skin\.image: .*missing\.png does not exist inside the project/);
  });
});
