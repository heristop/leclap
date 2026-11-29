import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, vi } from 'vitest';
import { Resvg } from '@resvg/resvg-wasm';
import { rasteriseSvg } from '@/services/svg-raster-node';
import { SVG_MAX_BYTES } from '@/core/svg-raster';

const enc = (text: string) => new TextEncoder().encode(text);
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="100" height="100" fill="#f00"/></svg>';

function pngSize(png: Uint8Array): { width: number; height: number; colorType: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);

  return { width: view.getUint32(16), height: view.getUint32(20), colorType: png[25] };
}

describe('rasteriseSvg', () => {
  it('rasterises an SVG to a PNG of the requested width', async () => {
    const out = await rasteriseSvg(enc(SVG), { width: 320 });

    expect(pngSize(out)).toMatchObject({ width: 320, height: 160 });
  });

  it('rasterises at the intrinsic size when no width is asked for', async () => {
    const out = await rasteriseSvg(enc(SVG), {});

    expect(pngSize(out)).toMatchObject({ width: 200, height: 100 });
  });

  it('caps an intrinsic width at 4096', async () => {
    const wide = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10000 100"><rect width="10" height="10"/></svg>';

    expect(pngSize(await rasteriseSvg(enc(wide), {})).width).toBe(4096);
  });

  it('frees every resvg instance it makes', async () => {
    await rasteriseSvg(enc(SVG), { width: 64 });
    const freed = vi.spyOn(Resvg.prototype, 'free');
    const created = vi.spyOn(Resvg.prototype, 'render');

    await rasteriseSvg(enc(SVG), {});

    // One instance reads the intrinsic width, one renders; both are freed.
    expect(created).toHaveBeenCalledTimes(1);
    expect(freed).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  it('frees the rendered image when its PNG cannot be read', async () => {
    const image = {
      asPng: () => {
        throw new Error('out of memory');
      },
      free: vi.fn(),
    };

    vi.spyOn(Resvg.prototype, 'render').mockReturnValue(
      image as unknown as ReturnType<InstanceType<typeof Resvg>['render']>
    );

    try {
      await expect(rasteriseSvg(enc(SVG), { width: 64 })).rejects.toThrow('out of memory');
      expect(image.free).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('keeps transparency', async () => {
    const out = await rasteriseSvg(enc(SVG), { width: 64 });

    expect(pngSize(out).colorType).toBe(6);
  });

  it('caps the width at 4096', async () => {
    const out = await rasteriseSvg(enc(SVG), { width: 9000 });

    expect(pngSize(out).width).toBe(4096);
  });

  it('rejects a file that is not SVG', async () => {
    await expect(rasteriseSvg(enc('hello'), { width: 64 })).rejects.toThrow(/not an SVG/);
  });

  it('rejects an SVG over the size limit, naming the limit', async () => {
    const big = enc(`${SVG}${' '.repeat(SVG_MAX_BYTES)}`);

    await expect(rasteriseSvg(big, { width: 64 })).rejects.toThrow(/5 MB/);
  });

  it('does not fetch external images', async () => {
    let connections = 0;
    const server = createServer((_req, res) => res.end()).on('connection', () => {
      connections += 1;
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><image href="http://127.0.0.1:${port}/x.png" width="10" height="10"/><image xlink:href="file:///etc/hosts" width="10" height="10"/></svg>`;

    try {
      const out = await rasteriseSvg(enc(svg), { width: 20 });

      expect(pngSize(out).width).toBe(20);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(connections).toBe(0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
