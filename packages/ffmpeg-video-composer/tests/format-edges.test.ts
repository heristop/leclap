import { describe, it, expect } from 'vitest';
import { resolveFormat } from '@/core/formats';
import { scaleAuthoredPixels } from '@/core/resolution-pixels';
import { buildPixelMap, prepareMotion } from '@/director/prepare-build';
import { canvasFor } from '@/services/geometry/canvas';
import { collectGeometryWarnings } from '@/services/geometry';
import { TemplateValidator } from '@/services/TemplateValidator';

const text = (values: Record<string, unknown>) => ({
  type: 'drawtext',
  values: { text: { en: 'hi' }, fontsize: 40, x: 640, y: 360, ...values },
});

const template = (extra: { values?: Record<string, unknown>; formats?: object; global?: object }) => ({
  global: { orientation: 'landscape', musicEnabled: false, ...extra.global },
  sections: [{ name: 'a', type: 'color_background', options: { duration: 1 }, filters: [text(extra.values ?? {})] }],
  ...(extra.formats === undefined ? {} : { formats: extra.formats }),
});

function render(descriptor: Record<string, unknown>, format: string) {
  const resolved = resolveFormat(descriptor as never, format).descriptor as never;
  const { factor, dx, dy } = buildPixelMap(resolved);
  const out = prepareMotion(resolved, {
    pixelFactor: factor,
    pixelOffset: dx || dy ? { x: dx, y: dy } : undefined,
  }) as any;

  return out.sections[0].filters[0].values as Record<string, unknown>;
}

describe('geometry follows global.resolution', () => {
  it.each([
    ['landscape', '1080p', 1920, 1080],
    ['portrait', '4k', 2160, 3840],
    ['square', '720p', 720, 720],
    ['feed', '1080p', 1080, 1350],
    ['cinema', '1080p', 2520, 1080],
  ])('measures a %s frame at %s as %sx%s', (orientation, resolution, width, height) => {
    expect(canvasFor(orientation, resolution)).toEqual({ width, height });
  });

  it('keeps the default canvas without a resolution', () => {
    expect(canvasFor('landscape')).toEqual({ width: 1280, height: 720 });
    expect(canvasFor('square')).toEqual({ width: 1080, height: 1080 });
  });

  const placed = (global: Record<string, unknown>) =>
    ({
      global: { musicEnabled: false, orientation: 'landscape', ...global },
      sections: [
        {
          name: 'a',
          type: 'color_background',
          options: { duration: 2 },
          filters: [
            {
              type: 'drawtext',
              values: { text: { en: 'Right' }, fontsize: 48, fontcolor: '#FFFFFF', x: 1100, y: 300 },
            },
          ],
        },
      ],
    }) as never;

  it('does not flag landscape text at x:1100 once the frame is 1080p, where it ends near 1850 of 1920', async () => {
    const codes = (await collectGeometryWarnings(placed({ resolution: '1080p' }))).map((w) => w.code);

    expect(codes).not.toContain('text_out_of_frame');
  });

  it('still flags a position that leaves the 1080p frame', async () => {
    const wide = placed({ resolution: '1080p' }) as any;

    wide.sections[0].filters[0].values.x = 1290;

    expect((await collectGeometryWarnings(wide)).map((w) => w.code)).toContain('text_out_of_frame');
  });

  it('flags a position that leaves the 720p frame (control)', async () => {
    const narrow = placed({}) as any;

    narrow.sections[0].filters[0].values.x = 1250;

    const codes = (await collectGeometryWarnings(narrow)).map((w) => w.code);

    expect(codes).toContain('text_out_of_frame');
  });
});

describe('a $format branch is always in its own frame, even restating the default', () => {
  it('a restated feed value is feed px, not the authored position', () => {
    const values = { x: { $format: { default: 640, feed: 640 } } };

    expect(render(template({ values }), 'feed').x).toBe(640);
  });

  it('a restated value taken through portrait is portrait px', () => {
    const values = { x: { $format: { default: 640, portrait: 640 } } };
    // 640 on a 720 wide portrait frame, fitted in 720x900 (s = 900/1280): 640 * 0.703125 + 106.875 = 557
    const placed = render(template({ values }), 'feed');

    expect(placed.x).toBe(557);
  });

  it('a default alone is still the authored position', () => {
    const values = { x: { $format: { default: 640, portrait: 100 } } };

    expect(render(template({ values }), 'cinema').x).toBe(840);
    expect(render(template({}), 'feed').x).toBe(360);
  });

  it('a different branch value is still its own frame', () => {
    const values = { x: { $format: { default: 640, feed: 641 } } };

    expect(render(template({ values }), 'feed').x).toBe(641);
  });

  it('an override that restates the default is its own frame too', () => {
    const formats = { feed: { sections: { a: { filters: [text({ x: 640 })] } } } };

    expect(render(template({ formats }), 'feed').x).toBe(640);
  });

  it('what the branch does not touch stays the authored layout', () => {
    const values = { x: { $format: { default: 640, feed: 640 } } };
    const placed = render(template({ values }), 'feed');

    expect(placed).toMatchObject({ y: 450, fontsize: 23 });
  });
});

describe('pixel positions inside expressions', () => {
  const feed = (descriptor: object) => {
    const { factor, dx, dy } = buildPixelMap({ global: { orientation: 'landscape', aspect: '4:5' } } as never);

    return scaleAuthoredPixels(descriptor, factor, { x: dx, y: dy });
  };
  const x = (value: unknown, key = 'x') =>
    (feed({ sections: [{ name: 'a', filters: [{ type: 'drawtext', values: { [key]: value } }] }] }) as any).sections[0]
      .filters[0].values[key];

  it('rebases the anchor of a time expression like a plain position', () => {
    // 640 -> 360 (s 0.5625, centred), the 10 px per second speed is a rate and stays
    expect(x('640+10*t')).toBe('360+10*t');
    expect(x('1280-10*t')).toBe('720-10*t');
  });

  it('only scales a literal that offsets a frame term', () => {
    expect(x('(W-w)/2+20')).toBe('(W-w)/2+11');
    expect(x('(H-h)/2+20', 'y')).toBe('(H-h)/2+11');
  });

  it('leaves W/H/t-only terms and lone non-position expressions alone', () => {
    expect(x('W/2+10*t')).toBe('W/2+10*t');
    expect(x('t*100')).toBe('t*100');
  });

  it('moves one anchor only, even with several literals', () => {
    // y is centred by 247.5: 100 -> 304 (anchor), 540 -> 304 (a length, scaled only)
    expect(x('100+540+10*t', 'y')).toBe('304+304+10*t');
  });

  it('leaves a time expression that is not a line (its numbers are times as much as pixels)', () => {
    expect(x('if(gt(t,2),640,100)')).toBe('if(gt(t,2),640,100)');
    expect(x('640-(t-0.5)*200')).toBe('640-(t-0.5)*200');
  });

  it('does not touch a time expression outside a position key', () => {
    expect(x('if(gt(t,2),640,100)', 'enable')).toBe('if(gt(t,2),640,100)');
  });
});

describe('spin at an extreme aspect', () => {
  const doc = (global: Record<string, unknown>, type = 'spin') => ({
    global: { musicEnabled: false, ...global },
    sections: [
      { name: 'a', type: 'color_background', options: { duration: 2 }, transition: { type, duration: 1 } },
      { name: 'b', type: 'color_background', options: { duration: 2 } },
    ],
  });
  const codes = (descriptor: object) =>
    new TemplateValidator().getMotionWarnings(descriptor).map((warning) => warning.code);

  it.each(['4:1', '1:4'])('says a %s frame crossfades instead of spinning', (aspect) => {
    const warning = new TemplateValidator()
      .getMotionWarnings(doc({ aspect }))
      .find((entry) => entry.code === 'spin_aspect_fallback');

    expect(warning?.path).toBe('sections[0].transition');
    expect(warning?.severity).toBe('warn');
  });

  it('also covers spin-ccw and the global default', () => {
    expect(codes(doc({ aspect: '4:1' }, 'spin-ccw'))).toContain('spin_aspect_fallback');

    const descriptor = doc({ aspect: '4:1', transition: { type: 'spin', duration: 1 } }) as any;

    delete descriptor.sections[0].transition;
    expect(
      new TemplateValidator().getMotionWarnings(descriptor).find((e) => e.code === 'spin_aspect_fallback')?.path
    ).toBe('global.transition');
  });

  it('stays quiet where the spin turns', () => {
    expect(codes(doc({ aspect: '21:9' }))).not.toContain('spin_aspect_fallback');
    expect(codes(doc({ orientation: 'landscape' }))).not.toContain('spin_aspect_fallback');
  });

  it('stays quiet on other transitions at the same aspect', () => {
    expect(codes(doc({ aspect: '4:1' }, 'fade'))).not.toContain('spin_aspect_fallback');
  });

  it('follows the resolution (a frame is wide in px)', () => {
    expect(codes(doc({ aspect: '3:1', resolution: '4k' }))).toContain('spin_aspect_fallback');
    expect(codes(doc({ aspect: '3:1', resolution: '720p' }))).not.toContain('spin_aspect_fallback');
  });
});
