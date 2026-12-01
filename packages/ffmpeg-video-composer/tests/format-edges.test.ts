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

  it('a restated expression is in its own frame too', () => {
    const values = { x: { $format: { default: 'w-150', feed: 'w-150' } } };
    const authored = { x: { $format: { default: 'w-150', portrait: 'w-100' } } };

    // 150 px in the feed frame, not the landscape 150 px of the default shrunk with it (84)
    expect(render(template({ values }), 'feed').x).toBe('w-150');
    expect(render(template({ values: authored }), 'cinema').x).toBe('w-150');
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
  // landscape into feed: s = 0.5625, centred by (0, 247.5)
  const wrap = (values: Record<string, unknown>) => ({
    sections: [{ name: 'a', filters: [{ type: 'drawtext', values }] }],
  });
  const valuesOf = (descriptor: unknown) =>
    (descriptor as ReturnType<typeof wrap>).sections[0].filters[0].values as Record<string, unknown>;
  const feed = (values: Record<string, unknown>) => {
    const { factor, dx, dy } = buildPixelMap({ global: { orientation: 'landscape', aspect: '4:5' } } as never);

    return valuesOf(scaleAuthoredPixels(wrap(values), factor, { x: dx, y: dy }));
  };
  const x = (value: unknown, key = 'x') => feed({ [key]: value })[key];

  it('rebases the anchor of a time line like a plain position and scales its rate', () => {
    expect(x('640+10*t')).toBe('360+5.63*t');
    expect(x('1280-10*t')).toBe('720-5.63*t');
    expect(x('1280-t*30')).toBe('720-t*16.88');
    expect(x('t*10+640')).toBe('t*5.63+360');
    expect(x('t+100')).toBe('0.56*t+56');
    expect(x('t*100')).toBe('t*56.25');
  });

  it('keeps a rate in step with the frame at a bigger resolution (no offset)', () => {
    const out = valuesOf(scaleAuthoredPixels(wrap({ x: '640+10*t', y: '1280-t*30' }), 1.5));

    expect(out).toEqual({ x: '960+15*t', y: '1920-t*45' });
  });

  it('takes signed anchors and rates: the off-screen slide-in, a leading minus or plus', () => {
    expect(x('-200+300*t')).toBe('-112+168.75*t');
    expect(x('-200+300*t', 'y')).toBe('135+168.75*t');
    expect(x('-10*t+640')).toBe('-5.63*t+360');
    expect(x('+640+10*t')).toBe('360+5.63*t');
  });

  it('moves one anchor only, even with several', () => {
    // y is centred by 247.5: 100 -> 304 (anchor), 540 -> 304 (a length, scaled only)
    expect(x('100+540+10*t', 'y')).toBe('304+304+5.63*t');
  });

  it('follows the zero rule of a plain position: a bare 0 anchor is a pixel only beside a pixel size', () => {
    expect(feed({ y: '0+10*t' }).y).toBe('0+5.63*t');
    expect(feed({ y: '0+10*t', w: 300 }).y).toBe('248+5.63*t');
  });

  it('only scales a literal that offsets a frame term', () => {
    expect(x('(W-w)/2+20')).toBe('(W-w)/2+11');
    expect(x('(H-h)/2+20', 'y')).toBe('(H-h)/2+11');
  });

  it.each(['W/2+10*t', '(640+10*t)', 't/2', 't*t', '1e3+t', 'if(gt(t,2),640,100)', '640-(t-0.5)*200'])(
    'leaves %s whole',
    (expression) => {
      expect(x(expression)).toBe(expression);
    }
  );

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

    const base = doc({ aspect: '4:1', transition: { type: 'spin', duration: 1 } });
    const descriptor = { ...base, sections: base.sections.map(({ transition: _own, ...section }) => section) };

    expect(
      new TemplateValidator().getMotionWarnings(descriptor).find((e) => e.code === 'spin_aspect_fallback')?.path
    ).toBe('global.transition');
  });

  it('reads a section transition without a type like the renderer: it wins whole, so nothing spins', () => {
    const base = doc({ aspect: '4:1', transition: { type: 'spin', duration: 1 } });
    const typeless = { ...base, sections: [{ ...base.sections[0], transition: { duration: 1 } }, base.sections[1]] };

    expect(codes(typeless)).not.toContain('spin_aspect_fallback');
  });

  it('stays quiet where the spin turns', () => {
    expect(codes(doc({ aspect: '21:9' }))).not.toContain('spin_aspect_fallback');
    expect(codes(doc({ orientation: 'landscape' }))).not.toContain('spin_aspect_fallback');
  });

  it('stays quiet on other transitions at the same aspect', () => {
    expect(codes(doc({ aspect: '4:1' }, 'fade'))).not.toContain('spin_aspect_fallback');
  });

  it.each([
    ['720p', '7:2', true],
    ['720p', '21:9', false],
    ['1080p', '3:1', true],
    ['1080p', '2:1', false],
    ['4k', '21:9', true],
    ['4k', '16:9', false],
  ])(
    'at %s a %s frame falls back: %s (the frame size in px decides, not the ratio alone)',
    (resolution, aspect, falls) => {
      expect(codes(doc({ aspect, resolution })).includes('spin_aspect_fallback')).toBe(falls);
    }
  );

  it('follows the resolution (a frame is wide in px)', () => {
    expect(codes(doc({ aspect: '3:1', resolution: '4k' }))).toContain('spin_aspect_fallback');
    expect(codes(doc({ aspect: '3:1', resolution: '720p' }))).not.toContain('spin_aspect_fallback');
  });
});
