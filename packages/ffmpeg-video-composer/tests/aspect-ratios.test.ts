import { describe, expect, it } from 'vitest';
import { baseFormatOf, parseAspect, aspectOrientation } from '@/core/aspect';
import { resolutionFactor, resolutionScale } from '@/core/resolution';
import { resolveBuildVideoConfig, buildPixelFactor, buildPixelMap, prepareMotion } from '@/director/prepare-build';
import { effectiveOrientation, resolvePlatform, PLATFORMS } from '@/core/platforms';
import { resolveFormat, resolveMarkers } from '@/core/formats';
import { formatAdvisories } from '@/core/formats/advisories';
import { canvasFor } from '@/services/geometry/canvas';
import { TemplateValidator } from '@/services/TemplateValidator';

const GRID: Array<[string, string, string]> = [
  ['feed', '720p', '720:900'],
  ['feed', '1080p', '1080:1350'],
  ['classic', '720p', '960:720'],
  ['classic', '1080p', '1440:1080'],
  ['cinema', '720p', '1680:720'],
  ['cinema', '1080p', '2520:1080'],
  ['tall', '720p', '720:1080'],
  ['tall', '1080p', '1080:1620'],
  ['5:4', '720p', '900:720'],
  ['1:4', '720p', '720:2880'],
  ['4:1', '720p', '2880:720'],
  ['7:3', '720p', '1680:720'],
];

describe('frame sizes through the short side', () => {
  it.each(GRID)('%s at %s renders %s', (orientation, resolution, expected) => {
    expect(resolutionScale(orientation, resolution)).toBe(expected);
  });

  it('keeps every side even', () => {
    for (const aspect of ['3:7', '11:13', '17:5', '2:5']) {
      const [w, h] = resolutionScale(aspect, '720p').split(':').map(Number);

      expect(w % 2).toBe(0);
      expect(h % 2).toBe(0);
    }
  });

  it('defaults new formats to 720p, with no resolution asked', () => {
    expect(resolveBuildVideoConfig({ scale: '1280:720' }, { global: { orientation: 'feed' } })?.scale).toBe('720:900');
    expect(resolveBuildVideoConfig({ scale: '1280:720' }, { global: { orientation: 'cinema' } })?.scale).toBe(
      '1680:720'
    );
    expect(resolveBuildVideoConfig({ scale: '1280:720' }, { global: { aspect: '5:4' } })?.scale).toBe('900:720');
  });

  it('follows global.resolution', () => {
    const config = resolveBuildVideoConfig(
      { scale: '1280:720' },
      { global: { orientation: 'feed', resolution: '1080p' } }
    );

    expect(config?.scale).toBe('1080:1350');
  });

  it('keeps the short side of a host scale', () => {
    expect(
      resolveBuildVideoConfig({ scale: '1920:1080' }, { global: { orientation: 'feed' } }, '1920:1080')?.scale
    ).toBe('1080:1350');
  });

  it('leaves the three existing formats byte-identical', () => {
    const base = { scale: '1280:720' };

    expect(resolveBuildVideoConfig(base, { global: {} })).toEqual(base);
    expect(resolveBuildVideoConfig(base, { global: { orientation: 'portrait' } })?.scale).toBe('720:1280');
    expect(resolveBuildVideoConfig(base, { global: { orientation: 'square' } })?.scale).toBe('1080:1080');
    expect(resolutionScale('landscape', '1080p')).toBe('1920:1080');
    expect(resolutionScale('portrait', '1080p')).toBe('1080:1920');
    expect(resolutionScale('square', '720p')).toBe('720:720');
  });

  it('scales a template written in the frame itself like global.resolution', () => {
    expect(resolutionFactor('feed', '720p')).toBe(1);
    expect(resolutionFactor('cinema', '1080p')).toBe(1.5);
    expect(resolutionFactor('5:4', '720p')).toBe(1);
    expect(buildPixelFactor({ global: { orientation: 'tall', resolution: '1080p' } })).toBe(1.5);
    expect(buildPixelFactor({ global: { orientation: 'feed' } })).toBe(1);
  });

  it('fits a base-authored frame inside the new one (contain)', () => {
    // landscape 1280x720 into feed 720x900: the width binds (720/1280).
    expect(resolutionFactor('feed', '720p', 'landscape')).toBe(0.5625);
    // landscape into cinema 1680x720: the height binds, the short side ratio.
    expect(resolutionFactor('cinema', '720p', 'landscape')).toBe(1);
    expect(resolutionFactor('cinema', '1080p', 'landscape')).toBe(1.5);
    expect(resolutionFactor('classic', '720p', 'landscape')).toBe(0.75);
    // portrait 720x1280 into tall 720x1080: the height binds.
    expect(resolutionFactor('tall', '720p', 'portrait')).toBe(0.84375);
    // a square template (1080) into 5:4 at 720p.
    expect(resolutionFactor('5:4', '720p', 'square')).toBeCloseTo(2 / 3);
    expect(buildPixelFactor({ global: { orientation: 'landscape', aspect: '4:5' } })).toBe(0.5625);
  });

  it('gives the geometry checks the same canvas the build renders', () => {
    expect(canvasFor('feed')).toEqual({ width: 720, height: 900 });
    expect(canvasFor('cinema')).toEqual({ width: 1680, height: 720 });
    expect(canvasFor('portrait')).toEqual({ width: 720, height: 1280 });
  });
});

describe('global.aspect', () => {
  it('reduces a ratio and names it when a format has it', () => {
    expect(aspectOrientation('8:10')).toBe('feed');
    expect(aspectOrientation('16:9')).toBe('landscape');
    expect(aspectOrientation('10:8')).toBe('5:4');
  });

  it('wins over orientation and platform', () => {
    expect(effectiveOrientation({ aspect: '5:4', orientation: 'portrait', platform: 'tiktok' })).toBe('5:4');
    expect(effectiveOrientation({ aspect: 'nope', orientation: 'portrait' })).toBe('portrait');
  });

  it.each([
    ['5', 'aspect_invalid'],
    ['a:b', 'aspect_invalid'],
    ['5:0', 'aspect_invalid'],
    ['0:5', 'aspect_invalid'],
    ['1.5:1', 'aspect_invalid'],
    ['-4:3', 'aspect_invalid'],
    ['1:5', 'aspect_out_of_range'],
    ['9:2', 'aspect_out_of_range'],
    ['32:9', undefined],
    ['1:4', undefined],
    ['4:1', undefined],
  ])('validates %s as %s', (aspect, code) => {
    const parsed = parseAspect(aspect);
    const result = new TemplateValidator().validateTemplate({
      global: { aspect },
      sections: [{ name: 'a', type: 'video', duration: 2, options: {}, filters: [] }],
    });
    const codes = (result.errors ?? []).map((error) => error.code);

    if (code === undefined) {
      expect('ratio' in parsed).toBe(true);
      expect(codes).not.toContain('aspect_invalid');
      expect(codes).not.toContain('aspect_out_of_range');
      return;
    }

    expect('code' in parsed && parsed.code).toBe(code);
    expect(codes).toContain(code);
  });

  it('rejects a non-string aspect', () => {
    const result = new TemplateValidator().validateTemplate({
      global: { aspect: 5 },
      sections: [{ name: 'a', type: 'video', duration: 2, options: {}, filters: [] }],
    });

    expect(result.success).toBe(false);
  });
});

describe('platforms', () => {
  it('maps instagram-feed to 4:5 and pinterest to 2:3', () => {
    expect(resolvePlatform('instagram-feed')?.orientation).toBe('feed');
    expect(resolvePlatform('ig-feed')?.id).toBe('instagram-feed');
    expect(resolvePlatform('pinterest')?.orientation).toBe('tall');
    expect(effectiveOrientation({ platform: 'instagram-feed' })).toBe('feed');
  });

  it('keeps every platform frame on its own ratio', () => {
    for (const platform of Object.values(PLATFORMS)) {
      const [w, h] = resolutionScale(platform.orientation, '1080p').split(':').map(Number);
      const ratio = platform.frame.width / platform.frame.height;

      // x is the one deliberate 1280x720 frame.
      expect(Math.abs(ratio - w / h)).toBeLessThan(0.05);
    }
  });

  it('keeps the safe zones inside the frame', () => {
    for (const platform of Object.values(PLATFORMS)) {
      expect(platform.safe.top + platform.safe.bottom).toBeLessThan(1);
      expect(platform.safe.left + platform.safe.right).toBeLessThan(1);
    }
  });
});

describe('$format fallback', () => {
  const marker = (spec: Record<string, unknown>) => ({ value: { $format: spec } });
  const pick = (spec: Record<string, unknown>, format: Parameters<typeof resolveMarkers>[1]) => {
    const issues: never[] = [];
    const out = resolveMarkers(marker(spec), format, '', issues) as { value: unknown };

    return { value: out.value, issues };
  };

  it.each([
    ['feed', 'portrait'],
    ['tall', 'portrait'],
    ['classic', 'landscape'],
    ['cinema', 'landscape'],
  ] as const)('%s takes the %s value when it has none of its own', (format, base) => {
    expect(pick({ landscape: 'L', portrait: 'P', square: 'S', default: 'D' }, format).value).toBe(
      base === 'portrait' ? 'P' : 'L'
    );
  });

  it('prefers its own key, then the nearest, then default', () => {
    expect(pick({ feed: 'F', portrait: 'P', default: 'D' }, 'feed').value).toBe('F');
    expect(pick({ square: 'S', default: 'D' }, 'feed').value).toBe('D');
    expect(pick({ landscape: 'L', default: 'D' }, 'cinema').value).toBe('L');
  });

  it('reports a missing value when nothing matches and there is no default', () => {
    expect(pick({ square: 'S' }, 'cinema').issues).toHaveLength(1);
  });

  it('keeps the three existing formats unchanged', () => {
    expect(pick({ portrait: 'P', default: 'D' }, 'landscape').value).toBe('D');
    expect(pick({ landscape: 'L', portrait: 'P', square: 'S' }, 'square').value).toBe('S');
  });

  it('falls back to the nearest base format for a custom ratio', () => {
    expect(baseFormatOf('5:4')).toBe('square');
    expect(baseFormatOf('32:9')).toBe('landscape');
    expect(baseFormatOf('1:3')).toBe('portrait');
    expect(baseFormatOf('feed')).toBe('portrait');
    expect(baseFormatOf('cinema')).toBe('landscape');
  });

  it('resolves a custom aspect through its nearest base format', () => {
    const template = {
      global: { aspect: '21:10' },
      sections: [
        {
          name: 'a',
          type: 'color_background',
          options: { duration: 1, size: { $format: { landscape: 7, portrait: 3, default: 1 } } },
        },
      ],
    };
    const { descriptor, format, issues } = resolveFormat(template);

    expect(issues).toEqual([]);
    expect(format).toBe('landscape');
    expect((descriptor.sections[0] as any).options.size).toBe(7);
    expect(descriptor.global.aspect).toBe('21:10');
  });

  it('applies the portrait override to feed and tall, the landscape one to cinema', () => {
    const template = {
      global: { orientation: 'landscape' },
      sections: [{ name: 'a', type: 'color_background', options: { duration: 1 } }],
      formats: { portrait: { global: { fps: 25 } } },
    };

    expect(resolveFormat(template, 'feed').descriptor.global).toMatchObject({ fps: 25, aspect: '4:5' });
    expect(resolveFormat(template, 'cinema').descriptor.global).toMatchObject({ aspect: '21:9' });
    expect((resolveFormat(template, 'cinema').descriptor.global as any).fps).toBeUndefined();
  });

  it('drops a custom aspect when a named format is asked for', () => {
    const template = { global: { aspect: '5:4' }, sections: [] };

    expect(resolveFormat(template, 'feed').descriptor.global).toEqual({ orientation: 'square', aspect: '4:5' });
    expect(resolveFormat(template, 'portrait').descriptor.global).toEqual({ orientation: 'portrait' });
  });

  it('keeps the authored orientation: the frame it writes pixels for', () => {
    const template = { global: { orientation: 'landscape' }, sections: [] };
    const { global } = resolveFormat(template, 'feed').descriptor as { global: Record<string, string> };

    expect(global.orientation).toBe('landscape');
    expect(effectiveOrientation(global)).toBe('feed');
  });

  it('flags a declared format with an empty override as a crop, whatever the nearest one holds', () => {
    const template = {
      global: { orientation: 'landscape' },
      sections: [{ name: 'a', type: 'color_background', options: { duration: 1 } }],
      formats: { portrait: { global: { fps: 25 } }, feed: {} },
    };

    expect(formatAdvisories(template).map((a) => a.code)).toContain('format_crop_only');
  });
});

describe('authored pixels fitted inside a new frame', () => {
  const lowered = (descriptor: Record<string, any>, hostScale?: string) => {
    const { factor, dx, dy } = buildPixelMap(descriptor as never, hostScale);

    return prepareMotion(descriptor as never, {
      pixelFactor: factor,
      pixelOffset: dx || dy ? { x: dx, y: dy } : undefined,
    }) as any;
  };
  const section = (global: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    global: { musicEnabled: false, orientation: 'landscape', ...global },
    sections: [
      {
        name: 'a',
        type: 'color_background',
        options: { duration: 1 },
        filters: [
          { type: 'drawbox', values: { x: 100, y: 500, w: 600, h: 120, color: '#000', t: 'fill' } },
          { type: 'drawtext', values: { text: { en: 'hi' }, fontsize: 40, x: 120, y: 520 } },
        ],
        graphics: [
          {
            type: 'path',
            points: [
              [100, 610],
              [700, 610],
            ],
            thickness: 6,
            color: '#fff',
          },
        ],
        ...extra,
      },
    ],
  });

  it('moves a group uniformly: box, text and underline keep their relative geometry', () => {
    // landscape 1280x720 into feed 720x900: s = 0.5625, centred vertically (dy = 247.5).
    const out = lowered(section({ aspect: '4:5' })).sections[0];
    const box = out.filters[0].values;
    const text = out.filters[1].values;
    const rule = out.graphics[0];

    expect(box).toMatchObject({ x: 56, y: 529, w: 338, h: 68 });
    expect(text).toMatchObject({ x: 68, y: 540, fontsize: 23 });
    expect(rule.points).toEqual([
      [56, 591],
      [394, 591],
    ]);
    // The text still sits 11 px inside the box, the rule 62 px under the box top (authored: 20 and 110).
    expect(Math.abs(text.x - box.x - 0.5625 * 20)).toBeLessThan(1);
    expect(Math.abs(rule.points[0][1] - box.y - 0.5625 * 110)).toBeLessThan(1);
  });

  it('keeps a full-frame mask full-frame, centred', () => {
    const inputs = [
      { type: 'image', url: 'x.png', options: { mask: { shape: { type: 'rect', x: 0, y: 0, w: 1280, h: 720 } } } },
    ];
    const out = lowered(section({ aspect: '4:5' }, { inputs })).sections[0].inputs[0].options.mask.shape;

    // 720 wide, 405 high, centred in the 900-high frame: y = (900 - 405) / 2.
    expect(out).toMatchObject({ x: 0, y: 248, w: 720, h: 405 });
  });

  it('adds the offset to absolute path data and leaves relative moves scaled only', () => {
    const out = lowered(section({ aspect: '4:5' }, { graphics: [{ type: 'path', d: 'M100 610 L700 610 l0 100' }] }));

    expect(out.sections[0].graphics[0].d).toBe('M56 591 L394 591 l0 56');
  });

  it('moves a section mask drawn as a path with the rest of the frame (and scales its relative strokes)', () => {
    const mask = { shape: { type: 'path', d: 'M640 360 m0 -240 l70 170 z' }, feather: 6 };
    const out = lowered(section({ aspect: '4:5' }, { options: { duration: 1, mask } })).sections[0].options.mask;

    expect(out.shape.d).toBe('M360 450 m0 -135 l39 96 z');
    expect(out.feather).toBe(3);
  });

  it('leaves an authored frame in its own base format untouched', () => {
    const out = lowered(section({ orientation: 'landscape' }));

    expect(out.sections[0].filters[0].values).toMatchObject({ x: 100, y: 500, w: 600 });
  });

  it('maps and scales an explicit aspect that names another base frame, the same as any other ratio', () => {
    // landscape 1280x720 into portrait 720x1280 via aspect "9:16": s = 0.5625, dy = 437.5.
    const map = buildPixelMap(section({ aspect: '9:16' }) as never);

    expect(map.factor).toBe(0.5625);
    expect(map.dy).toBe(437.5);
    expect(lowered(section({ aspect: '9:16' })).sections[0].filters[0].values).toMatchObject({ x: 56, w: 338 });
    // a template written for portrait renders in portrait untouched
    expect(buildPixelMap({ global: { orientation: 'portrait', aspect: '9:16' } } as never)).toEqual({
      factor: 1,
      dx: 0,
      dy: 0,
    });
  });

  it('moves nothing under a host scale: sizes and positions both stay as written', () => {
    expect(buildPixelMap(section({ aspect: '4:5' }) as never, '720:900')).toEqual({ factor: 1, dx: 0, dy: 0 });
    expect(lowered(section({ aspect: '4:5' }), '720:900').sections[0].filters[0].values).toMatchObject({
      x: 100,
      w: 600,
    });
  });

  it('keeps authored pixels at the same relative size at 1080p', () => {
    const out = lowered(section({ aspect: '4:5', resolution: '1080p' })).sections[0].filters[1].values;

    // s = 0.84375 into 1080x1350: x 120 -> 101, fontsize 40 -> 34.
    expect(out).toMatchObject({ x: 101, fontsize: 34 });
  });
});

describe('timelines report the real frame', () => {
  it('motionTimeline and timingFrame follow aspect and the new formats, not 1280x720', async () => {
    const { motionTimeline } = await import('@/core/motion/timeline');
    const { timingFrame } = await import('@/core/timing/context');
    const sections = [{ name: 'a', type: 'color_background', options: { duration: 1 } }];

    for (const [global, width, height] of [
      [{ aspect: '4:5' }, 720, 900],
      [{ orientation: 'cinema' }, 1680, 720],
      [{ orientation: 'landscape', aspect: '5:4' }, 900, 720],
      [{ platform: 'instagram-feed' }, 720, 900],
    ] as const) {
      const descriptor = { global, sections } as never;

      expect(motionTimeline(descriptor)).toMatchObject({ width, height });
      expect(timingFrame(descriptor, {})).toMatchObject({ width, height });
    }
  });
});

describe('values that resolve through a fallback keep their own frame', () => {
  // A landscape template (1280x720) rendered as feed (720x900). A value taken from its portrait branch was
  // written for 720x1280, one from its feed branch for 720x900: each lands by its own frame, not the landscape one.
  const text = (values: Record<string, unknown>) => ({
    type: 'drawtext',
    values: { text: { en: 'hi' }, fontsize: 40, x: 640, y: 360, ...values },
  });
  const template = (extra: { values?: Record<string, unknown>; formats?: object }) => ({
    global: { orientation: 'landscape', musicEnabled: false },
    sections: [
      {
        name: 'a',
        type: 'color_background',
        options: { duration: 1 },
        filters: [text(extra.values ?? {})],
      },
    ],
    ...(extra.formats === undefined ? {} : { formats: extra.formats }),
  });
  const render = (descriptor: Record<string, unknown>, format: string) => {
    const resolved = resolveFormat(descriptor as never, format).descriptor as never;
    const { factor, dx, dy } = buildPixelMap(resolved);
    const out = prepareMotion(resolved, {
      pixelFactor: factor,
      pixelOffset: dx || dy ? { x: dx, y: dy } : undefined,
    }) as any;

    return out.sections[0].filters[0].values as Record<string, number>;
  };

  it('an override resolved through portrait lands inside the feed frame', () => {
    const formats = { portrait: { sections: { a: { filters: [text({ x: 360, y: 1100, fontsize: 44 })] } } } };
    const placed = render(template({ formats }), 'feed');

    // 1100 on a 1280-high portrait frame is 773 on the 900-high feed one (s = 0.703), never 1375.
    expect(placed.y).toBeLessThan(900);
    // x 360 is the middle of the portrait frame, so it stays the middle of the feed frame.
    expect(placed).toMatchObject({ x: 360, y: 773, fontsize: 31 });
  });

  it('a $format value that falls back to its portrait branch does the same', () => {
    const values = { y: { $format: { portrait: 1100, default: 360 } } };
    const placed = render(template({ values }), 'feed');

    expect(placed.y).toBe(773);
    // what the marker did not touch is still the landscape layout: x 640 -> 360, size 40 -> 23
    expect(placed).toMatchObject({ x: 360, fontsize: 23 });
  });

  it('a value from the exact feed branch is already in the feed frame', () => {
    const values = { y: { $format: { feed: 800, portrait: 1100, default: 360 } } };

    expect(render(template({ values }), 'feed').y).toBe(800);
  });

  it('leaves the three base formats exactly as authored per format', () => {
    const values = { y: { $format: { portrait: 1100, default: 360 } } };

    expect(render(template({ values }), 'portrait').y).toBe(1100);
    expect(render(template({ values }), 'landscape').y).toBe(360);
  });
});

describe('encoder level for the new frames', () => {
  it('gives 21:9 at 4k the H.264 level its frame needs', async () => {
    const { h264LevelFor } = await import('@/core/encoding');

    expect(resolutionScale('cinema', '4k')).toBe('5040:2160');
    expect(h264LevelFor('5040:2160', 30)).toBe('6.0');
    expect(h264LevelFor(resolutionScale('feed', '1080p'), 30)).toBeNull();
    expect(h264LevelFor(resolutionScale('3:1', '4k'), 30)).toBe('6.0');
  });
});
