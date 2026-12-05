import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TemplateDescriptor } from 'ffmpeg-video-composer';
import { CURSOR_IMAGE_BYTES, cursorImageRefusals, imageSize, loadCursorImages } from '../src/cursor-images';
import { bindChecked } from '../src/render-args';

// #260: a project brings its own cursor image (`cursor.skin: { image, hotspot }`). The CLI reads it as it reads a pointer
// track: from inside the project only, a regular file, bounded in bytes and in pixels, a PNG or a WebP by its header,
// and hands the engine its real path and size under the very string the content or the project file wrote.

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

  it('reads the size of a PNG and of the three WebP forms from their header', () => {
    expect(imageSize(png(64, 48))).toEqual({ width: 64, height: 48 });
    expect(imageSize(webpLossless(300, 2))).toEqual({ width: 300, height: 2 });
    expect(imageSize(webpExtended(512, 100))).toEqual({ width: 512, height: 100 });
    expect(imageSize(webpLossy(40, 41))).toEqual({ width: 40, height: 41 });
  });

  it('refuses an SVG, a GIF, a JPEG, an animated WebP and a truncated header', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');

    for (const head of [
      svg,
      Buffer.from('GIF89a\u000a\u0000\u000a\u0000'),
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      webpExtended(32, 32, 0x02),
      png(64, 48).subarray(0, 20),
    ]) {
      expect(imageSize(head)).toBeNull();
    }
  });

  it('loads the content image under the string it wrote, by its real path and size', async () => {
    await fs.mkdir(path.join(root, 'cursors'));
    const file = path.join(root, 'cursors', 'pen.png');
    await fs.writeFile(file, png(64, 64));

    expect(await loadCursorImages(content({ image: 'cursors/pen.png', hotspot: [2, 2] }), root, root)).toEqual({
      images: { 'cursors/pen.png': { path: file, width: 64, height: 64 } },
      refusals: [],
    });
  });

  it('reads the project file image against the project root, and the content image wins over it', async () => {
    await fs.mkdir(path.join(root, 'assets'));
    await fs.writeFile(path.join(root, 'assets', 'house.webp'), webpLossless(32, 32));
    await fs.writeFile(path.join(root, 'raw', 'own.png'), png(16, 16));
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
    await fs.writeFile(path.join(root, 'huge.png'), png(513, 8));
    const messages = async (image: string) =>
      (await cursorImageRefusals(content({ image, hotspot: [0, 0] }), root, root)).map((refusal) => refusal.message);

    expect(await messages('https://example.com/pen.png')).toEqual([
      expect.stringMatching(/a file inside the project, not a URL/),
    ]);
    expect(await messages('folder.png')).toEqual([expect.stringMatching(/is not a regular file/)]);
    expect(await messages('big.png')).toEqual([expect.stringMatching(/too large for a cursor image/)]);
    expect(await messages('pen.svg.png')).toEqual([expect.stringMatching(/is not a PNG or a still WebP/)]);
    expect(await messages('huge.png')).toEqual([expect.stringMatching(/513x8, more than 512 px a side/)]);
  });

  it('binds the image for the render: trusted by its real path, handed over as cursorImages', async () => {
    await fs.writeFile(path.join(root, 'pen.png'), png(32, 32));
    const fields = content({ image: 'pen.png', hotspot: [0, 0] });
    const bound = (await bindChecked({ fields }, template, { root, base: root })) as {
      cursorImages?: unknown;
      trustedFiles?: string[];
    };

    expect(bound.cursorImages).toEqual({ 'pen.png': { path: path.join(root, 'pen.png'), width: 32, height: 32 } });
    expect(bound.trustedFiles).toContain(path.join(root, 'pen.png'));
    await expect(
      bindChecked({ fields: content({ image: 'missing.png', hotspot: [0, 0] }) }, template, { root, base: root })
    ).rejects.toThrow(/cursor\.skin\.image: .*missing\.png does not exist inside the project/);
  });
});
