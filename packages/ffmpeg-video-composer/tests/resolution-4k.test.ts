import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampResolution,
  declareResolutions,
  resolutionFactor,
  resolutionScale,
  setResolutionPlatform,
  supportedResolutions,
} from '@/core/resolution';
import { resolveBuildVideoConfig } from '@/director/prepare-build';
import { TemplateValidator } from '@/services/TemplateValidator';
import { spinZooms } from '@/core/motion/transition-spin';
import { OPENH264_MAX_FRAME_PIXELS, buildVideoEncoderArgs, frameFitsOpenH264, h264LevelFor } from '@/core/encoding';
import { HTML_LAYER_DENSITY, htmlLayerDensity, htmlLayerKey } from '@/core/html/html-layer';
import { stageHtmlLayer, type HtmlStageContext } from '@/editor/html/stage-html-layer';
import type { HtmlRasteriser, HtmlRasterRequest } from '@/core/html/html-rasteriser';
import { encodePng } from '@/editor/presets/png-encode';
import type { ProjectConfig } from '@/core/types';
import { graphicToFilters } from '@/editor/presets/graphics';
import { blurFillGraph } from '@/editor/utils/reframe';
import type { Graphic } from '@/schemas/graphics.schemas';

afterEach(() => {
  setResolutionPlatform('node');
  declareResolutions('device');
});

describe('4k frames', () => {
  it.each([
    ['landscape', '3840:2160', 3],
    ['portrait', '2160:3840', 3],
    ['square', '2160:2160', 2],
  ])('%s renders %s at factor %s', (orientation, scale, factor) => {
    expect(resolutionScale(orientation, '4k')).toBe(scale);
    expect(resolutionFactor(orientation, '4k')).toBe(factor);
  });

  it('has even dimensions in every orientation', () => {
    for (const orientation of ['landscape', 'portrait', 'square']) {
      const [w, h] = resolutionScale(orientation, '4k').split(':').map(Number);

      expect(w % 2).toBe(0);
      expect(h % 2).toBe(0);
    }
  });
});

describe('platform-dependent 4k', () => {
  const base = { scale: '1280:720', setsar: '1/1' };
  const validate = () =>
    new TemplateValidator().validateTemplate({ global: { resolution: '4k' }, sections: [] }).errors ?? [];

  it('is supported on Node by default', () => {
    expect(supportedResolutions()).toContain('4k');
    expect(resolveBuildVideoConfig(base, { global: { resolution: '4k' } })?.scale).toBe('3840:2160');
    expect(validate().map((error) => error.code)).not.toContain('resolution_unsupported');
  });

  it.each(['browser', 'device'] as const)('is refused on %s with resolution_unsupported', (platform) => {
    setResolutionPlatform(platform);

    expect(supportedResolutions()).toEqual(['720p', '1080p']);
    expect(() => resolveBuildVideoConfig(base, { global: { resolution: '4k' } })).toThrow(/resolution_unsupported/);
    expect(validate().map((error) => error.code)).toContain('resolution_unsupported');
  });
});

describe('a host that declares 4k on device', () => {
  const base = { scale: '1280:720', setsar: '1/1' };
  const validate = () =>
    new TemplateValidator().validateTemplate({ global: { resolution: '4k' }, sections: [] }).errors ?? [];

  it('keeps 4k refused until the host declares it', () => {
    setResolutionPlatform('device');

    expect(supportedResolutions('device')).toEqual(['720p', '1080p']);
    expect(
      clampResolution({ global: { resolution: '4k' } }, 'on device', supportedResolutions('device'))
    ).toMatchObject({
      descriptor: { global: { resolution: '1080p' } },
      warning: expect.stringContaining('resolution_downgraded'),
    });
  });

  it('renders and validates 4k once declared, and only on device', () => {
    setResolutionPlatform('device');
    declareResolutions('device', ['720p', '1080p', '4k']);

    expect(supportedResolutions('device')).toEqual(['720p', '1080p', '4k']);
    expect(supportedResolutions('browser')).toEqual(['720p', '1080p']);
    expect(resolveBuildVideoConfig(base, { global: { resolution: '4k' } })?.scale).toBe('3840:2160');
    expect(validate().map((error) => error.code)).not.toContain('resolution_unsupported');
    expect(
      clampResolution({ global: { resolution: '4k' } }, 'on device', supportedResolutions('device')).warning
    ).toBeUndefined();
  });

  it('goes back to the default when the declaration is cleared', () => {
    setResolutionPlatform('device');
    declareResolutions('device', ['720p', '1080p', '4k']);
    declareResolutions('device');

    expect(supportedResolutions('device')).toEqual(['720p', '1080p']);
    expect(validate().map((error) => error.code)).toContain('resolution_unsupported');
  });
});

describe('the frame size OpenH264 accepts', () => {
  const frame = (orientation: string) => resolutionScale(orientation, '4k');

  it('names the limit', () => {
    expect(OPENH264_MAX_FRAME_PIXELS).toBe(9_437_184);
  });

  it.each(['landscape', 'portrait', 'square', 'feed', 'tall', 'classic', '2:1'])(
    'takes a 4k %s frame',
    (orientation) => {
      expect(frameFitsOpenH264(frame(orientation))).toBe(true);
    }
  );

  it.each(['cinema', '4:1', '1:4'])('refuses a 4k %s frame', (orientation) => {
    expect(frameFitsOpenH264(frame(orientation))).toBe(false);
  });

  it('takes a frame it cannot read', () => {
    expect(frameFitsOpenH264('')).toBe(true);
  });

  describe('validation on device', () => {
    const issues = (global: Record<string, unknown>) =>
      new TemplateValidator().validateTemplate({ global: { resolution: '4k', ...global }, sections: [] }).errors ?? [];

    it('refuses a 4k frame over the limit once the host declares 4k, naming the frame and suggesting 1080p', () => {
      setResolutionPlatform('device');
      declareResolutions('device', ['720p', '1080p', '4k']);

      const [error] = issues({ orientation: 'cinema' }).filter((item) => item.code === 'resolution_frame_too_large');

      expect(error.path).toBe('global.resolution');
      expect(error.message).toContain('5040x2160');
      expect(error.message).toContain('9437184');
      expect(error.suggestion).toBe('1080p');
      expect(issues({ aspect: '4:1' }).map((item) => item.code)).toContain('resolution_frame_too_large');
    });

    it('keeps the allowed frames valid', () => {
      setResolutionPlatform('device');
      declareResolutions('device', ['720p', '1080p', '4k']);

      for (const orientation of ['landscape', 'portrait', 'square', 'feed', 'tall']) {
        expect(issues({ orientation }).map((item) => item.code)).not.toContain('resolution_frame_too_large');
      }
    });

    it('says nothing on Node, nor at 1080p on device', () => {
      expect(issues({ orientation: 'cinema' }).map((item) => item.code)).not.toContain('resolution_frame_too_large');

      setResolutionPlatform('device');
      declareResolutions('device', ['720p', '1080p', '4k']);

      expect(issues({ orientation: 'cinema', resolution: '1080p' }).map((item) => item.code)).not.toContain(
        'resolution_frame_too_large'
      );
    });
  });
});

describe('4k encoder settings', () => {
  const config = (scale: string, fps = 30, codec = ''): ProjectConfig =>
    ({ videoConfig: { scale, fps }, codecConfig: { videoCodec: codec } }) as unknown as ProjectConfig;

  it('names the H.264 level the frame needs', () => {
    expect(h264LevelFor('1280:720', 30)).toBeNull();
    expect(h264LevelFor('1920:1080', 60)).toBeNull();
    expect(h264LevelFor('3840:2160', 30)).toBe('5.1');
    expect(h264LevelFor('2160:3840', 30)).toBe('5.1');
    expect(h264LevelFor('2160:2160', 30)).toBe('5.0');
    expect(h264LevelFor('3840:2160', 60)).toBe('5.2');
  });

  it('picks the lowest level that fits both the frame size and the macroblock rate (Table A-1)', () => {
    // 2160x2160 is 18225 macroblocks at 546750 MB/s: level 5.0 (22080, 589824), as x264 picks on its own.
    expect(h264LevelFor('2160:2160', 30)).toBe('5.0');
    // 21:9 at 4K is 42525 macroblocks, over the 36864 of levels 5.1 and 5.2: level 6.0.
    expect(h264LevelFor('5040:2160', 30)).toBe('6.0');
    expect(h264LevelFor('5040:2160', 60)).toBe('6.0');
    expect(h264LevelFor('5040:2160', 120)).toBe('6.1');
    // Past every level: no pin, x264 chooses.
    expect(h264LevelFor('16384:8192', 30)).toBeNull();
  });

  it('adds -level to the x264 args at 4k only', () => {
    expect(buildVideoEncoderArgs(config('3840:2160'))).toContain('-level 5.1');
    expect(buildVideoEncoderArgs(config('3840:2160', 60))).toContain('-level 5.2');
    expect(buildVideoEncoderArgs(config('1920:1080'))).not.toContain('-level');
    expect(buildVideoEncoderArgs(config('1280:720'))).not.toContain('-level');
  });

  it('leaves non-x264 encoders alone', () => {
    expect(buildVideoEncoderArgs(config('3840:2160', 30, 'libopenh264'))).not.toContain('-level');
    expect(buildVideoEncoderArgs(config('3840:2160', 30, 'h264_videotoolbox'))).not.toContain('-level');
  });
});

describe('html raster density', () => {
  it('stays at 2 up to a 2x frame, then follows the factor, capped', () => {
    expect(htmlLayerDensity(undefined)).toBe(HTML_LAYER_DENSITY);
    expect(htmlLayerDensity(1)).toBe(2);
    expect(htmlLayerDensity(1.5)).toBe(2);
    expect(htmlLayerDensity(2)).toBe(2);
    expect(htmlLayerDensity(3)).toBe(3);
    expect(htmlLayerDensity(2.5)).toBe(3);
    expect(htmlLayerDensity(9)).toBe(4);
  });

  it('keeps the key of a default render and changes it with the density', () => {
    const parts = { element: { type: 'div', props: {} } as never, fonts: [], width: 10, height: 10 };

    expect(htmlLayerKey(parts)).toBe(htmlLayerKey({ ...parts, density: HTML_LAYER_DENSITY }));
    expect(htmlLayerKey({ ...parts, density: 3 })).not.toBe(htmlLayerKey(parts));
  });

  it('draws the layer at the density its stage asks for', async () => {
    const requests: HtmlRasterRequest[] = [];
    const rasteriser: HtmlRasteriser = {
      version: 't',
      render: vi.fn(async (request: HtmlRasterRequest) => {
        requests.push(request);

        return { png: encodePng({ width: 2, height: 2, channels: 4, data: new Uint8Array(16) }), contentHeight: 1 };
      }),
    };
    const ctx = (density?: number): HtmlStageContext => ({
      filesystem: {
        stat: vi.fn(async () => false),
        writeFile: vi.fn(async () => undefined),
        readFile: vi.fn(async () => new Uint8Array([0])),
        resolveLocalAsset: vi.fn(async () => null),
      },
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      dir: '/p',
      section: 's',
      lookup: () => undefined,
      defaultFamily: 'Rubik',
      loadFont: vi.fn(async () => new Uint8Array([0])),
      rasteriser,
      memory: new Map(),
      density,
    });
    const card = { name: 'c', html: '<b>x</b>', width: 100, height: 50 };

    await stageHtmlLayer(card, ctx());
    await stageHtmlLayer(card, ctx(3));

    expect(requests.map((request) => request.density)).toEqual([2, 3]);
  });
});

describe('engine px defaults at 4k', () => {
  const glitchShift = (pixelFactor?: number) => {
    const filters = graphicToFilters({ type: 'glitch', at: 0, duration: 1, intensity: 1 } as Graphic, {
      width: 1280,
      height: 720,
      fps: 10,
      pixelFactor,
    });

    return Math.max(
      ...filters
        .filter((f) => f.type === 'rgbashift')
        .flatMap((f) =>
          [(f.values as Record<string, string>).rh, (f.values as Record<string, string>).bh].map((v) =>
            Math.abs(Number(v))
          )
        )
    );
  };

  it('pushes a glitch hit by an offset that grows with the frame', () => {
    expect(glitchShift(1)).toBeGreaterThan(0);
    expect(glitchShift(3)).toBeGreaterThan(glitchShift(1) * 2.5);
    expect(glitchShift(3)).toBeLessThanOrEqual(glitchShift(1) * 3 + 3);
  });

  it('blurs the fill behind a blur-fit clip by a radius that grows with the frame', () => {
    const sigma = (pixelFactor?: number) =>
      blurFillGraph('3840:2160', undefined, 30, pixelFactor)
        .flatMap((chain) => chain.filters)
        .find((f) => f.type === 'gblur')?.value;

    expect(sigma()).toBe('sigma=20');
    expect(sigma(3)).toBe('sigma=60');
    expect(
      blurFillGraph('3840:2160', { blur: 10 }, 30, 3)
        .flatMap((c) => c.filters)
        .find((f) => f.type === 'gblur')?.value
    ).toBe('sigma=30');
  });
});

describe('spin transition at 4k', () => {
  // The spin zooms its turned frame up to cover the corners: at 4K that intermediate canvas is the biggest
  // frame the engine draws. It stays inside what FFmpeg's scale and blend take (8192 a side), and the final
  // frame x264 sees is still the 4K one.
  it.each([
    ['landscape', 3840, 2160],
    ['portrait', 2160, 3840],
    ['square', 2160, 2160],
  ])('keeps the zoomed %s canvas within 8192 px a side', (_name, width, height) => {
    const zooms = spinZooms({
      id: 's',
      duration: 0.6,
      fps: 30,
      width,
      height,
      direction: 1,
      tail: 'a',
      in: 'b',
      mix: 'm',
    });
    const peak = Math.max(...zooms);

    expect(width * peak).toBeLessThanOrEqual(8192);
    expect(height * peak).toBeLessThanOrEqual(8192);
  });
});

describe('a validator told its platform', () => {
  it('refuses 4k for the browser whatever the module platform is', () => {
    const errors = new TemplateValidator({ resolutionPlatform: 'browser' }).validateTemplate({
      global: { resolution: '4k' },
      sections: [],
    }).errors;

    expect((errors ?? []).map((error) => error.code)).toContain('resolution_unsupported');
    expect(supportedResolutions()).toContain('4k');
  });
});
