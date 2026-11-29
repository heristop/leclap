import 'reflect-metadata';
import { describe, it, expect, vi, afterEach } from 'vitest';
import AssetManager from '@/editor/managers/AssetManager';
import AnimationComposer from '@/editor/AnimationComposer';
import { setSvgRasteriser } from '@/core/svg-raster';
import { stageSvgRaster } from '@/editor/utils/svg-stage';
import { validateSvgImages } from '@/services/svg-raster-validation';
import type { TemplateDescriptor } from '@/core/types';

const PNG = new Uint8Array([137, 80, 78, 71]);

function filesystem() {
  const written: Array<{ path: string; bytes: Uint8Array }> = [];

  return {
    written,
    getBuildPath: vi.fn(async (dir: string) => `/build/${dir}`),
    getTempDir: vi.fn(() => '/tmp'),
    resolveLocalAsset: vi.fn(async (url: string) => `/lib/${url.split('/').at(-1)}`),
    readFile: vi.fn(async () => new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    writeFile: vi.fn(async (path: string, bytes: Uint8Array) => {
      written.push({ path, bytes });
    }),
    stat: vi.fn(async () => false),
    fetch: vi.fn(),
    move: vi.fn(),
    unlink: vi.fn(),
  };
}

afterEach(() => setSvgRasteriser(null));

describe('svg raster cache', () => {
  it('draws a changed SVG again: the staged PNG is keyed on the bytes, not the url', async () => {
    const rasterise = vi.fn(async () => PNG);
    setSvgRasteriser(rasterise);
    const staged = new Set<string>();
    const fs = {
      ...filesystem(),
      stat: vi.fn(async (path: string) => staged.has(path)),
      writeFile: vi.fn(async (path: string) => {
        staged.add(path);
      }),
    };
    const source = { path: '/lib/logo.svg', url: 'brand/logo.svg', drawnWidth: 100 };

    const first = await stageSvgRaster(fs as never, source, '/build/assets');
    const again = await stageSvgRaster(fs as never, source, '/build/assets');

    expect(again).toBe(first);
    expect(rasterise).toHaveBeenCalledTimes(1);

    fs.readFile.mockResolvedValue(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="2"/>'));
    const changed = await stageSvgRaster(fs as never, source, '/build/assets');

    expect(changed).not.toBe(first);
    expect(changed).toMatch(/^\/build\/assets\/logo-.*\.png$/);
    expect(rasterise).toHaveBeenCalledTimes(2);
  });
});

describe('svg staging', () => {
  it('stages a rasterised PNG for an svg watermark', async () => {
    const rasterise = vi.fn(async () => PNG);
    setSvgRasteriser(rasterise);
    const fs = filesystem();
    const composer = new AnimationComposer({
      project: { config: { videoConfig: { scale: '1000:500' } }, finalVideo: '/build/output.mp4' },
      template: { descriptor: { global: { animations: [], watermark: { url: 'brand/logo.svg', scale: 0.1 } } } },
      logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
      ffmpegAdapter: {},
      filesystemAdapter: fs,
      variableManager: { mapVariables: (v: string) => v },
    } as never);

    const [staged] = await composer.loadAnimations();

    expect(staged.path).toMatch(/^\/build\/assets\/.*\.png$/);
    expect(fs.written[0].path).toBe(staged.path);
    expect(rasterise).toHaveBeenCalledWith(expect.anything(), { width: 200 });
  });

  it('draws an svg overlay whose scale is relative to its own size at its intrinsic size', async () => {
    const rasterise = vi.fn(async () => PNG);
    setSvgRasteriser(rasterise);
    const composer = new AnimationComposer({
      project: { config: { videoConfig: { scale: '1000:500' } }, finalVideo: '/build/output.mp4' },
      template: { descriptor: { global: { animations: [{ url: 'brand/logo.svg', scale: 'iw*0.5' }] } } },
      logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
      ffmpegAdapter: {},
      filesystemAdapter: filesystem(),
      variableManager: { mapVariables: (v: string) => v },
    } as never);

    await composer.loadAnimations();

    expect(rasterise).toHaveBeenCalledWith(expect.anything(), {});
  });

  it('stages a rasterised PNG for an svg image input at its intrinsic size, never in the library', async () => {
    const rasterise = vi.fn(async () => PNG);
    setSvgRasteriser(rasterise);
    const fs = filesystem();
    const section = { name: 's', type: 'image_background', options: {}, inputs: [] };
    const segment = { currentSection: section, assetsDir: '/build/assets' };
    const template = { descriptor: {}, assets: { fonts: {}, musics: {}, inputs: {} as Record<string, string> } };
    const manager = new AssetManager(
      template as never,
      { mapVariables: (v: string) => v } as never,
      segment as never,
      { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never,
      fs as never
    );

    await manager.fetchMedia({ name: 'logo', url: 'brand/logo.svg' } as never);

    expect(template.assets.inputs['brand/logo.svg']).toMatch(/^\/build\/assets\/logo-.*\.png$/);
    expect(rasterise).toHaveBeenCalledWith(expect.anything(), {});
  });

  it('reports image_svg_unsupported where no rasteriser is registered', () => {
    const template = {
      global: { watermark: { url: 'brand/logo.svg' } },
      sections: [{ name: 'a', type: 'image_background', options: { pictureUrl: 'x/a.svg' } }],
    } as unknown as TemplateDescriptor;

    const errors = validateSvgImages(template);

    expect(errors.map((e) => e.code)).toEqual(['image_svg_unsupported', 'image_svg_unsupported']);
    expect(errors[0].hint).toMatch(/export it as PNG/);
  });

  it('reports nothing once a rasteriser is registered', () => {
    setSvgRasteriser(async () => PNG);
    const template = { global: { watermark: { url: 'brand/logo.svg' } } } as unknown as TemplateDescriptor;

    expect(validateSvgImages(template)).toEqual([]);
  });
});
