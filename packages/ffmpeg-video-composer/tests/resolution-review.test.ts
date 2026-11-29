import { describe, expect, it } from 'vitest';
import { scaleAuthoredPixels } from '@/core/resolution-pixels';
import { captionToFilters } from '@/editor/presets/captions';

const section = (extra: Record<string, unknown>) => ({ sections: [{ name: 'a', type: 'color_background', ...extra }] });
const first = (descriptor: unknown) => (descriptor as { sections: Array<Record<string, any>> }).sections[0];
const scale = (extra: Record<string, unknown>) => first(scaleAuthoredPixels(section(extra), 1.5));

describe('named travel stays on text reveals', () => {
  it('leaves a kinetic exit preset alone and scales its travel', () => {
    const out = scale({ kinetic: [{ text: 'x', exit: 'rise', distance: 40 }] });

    expect(out.kinetic[0].exit).toBe('rise');
    expect(out.kinetic[0].distance).toBe(60);
  });

  it('keeps an object kinetic exit and scales its distance', () => {
    expect(scale({ kinetic: [{ text: 'x', exit: { preset: 'drop', distance: 20 } }] }).kinetic[0].exit).toEqual({
      preset: 'drop',
      distance: 30,
    });
  });
});

describe('targeted shapes', () => {
  it('keeps the fractions of a shape with a target and scales its stroke', () => {
    const out = scale({
      graphics: [
        { type: 'shape', preset: 'circle', target: 'layer:0', x: 0, y: 0, width: 1, height: 1, stroke: { width: 4 } },
      ],
    });

    expect(out.graphics[0]).toMatchObject({ x: 0, y: 0, width: 1, height: 1, stroke: { width: 6 } });
  });

  it('scales a free shape box and its px path, but not a path fitted by viewBox', () => {
    const out = scale({
      graphics: [
        { type: 'shape', d: 'M 0 0 L 40 0 L 40 40 Z', x: 100, y: 100, width: 200, height: 200 },
        {
          type: 'shape',
          d: 'M 0 0 L 40 0 L 40 40 Z',
          viewBox: [0, 0, 40, 40],
          x: 100,
          y: 100,
          width: 200,
          height: 200,
        },
      ],
    });

    expect(out.graphics[0]).toMatchObject({ d: 'M 0 0 L 60 0 L 60 60 Z', x: 150, width: 300 });
    expect(out.graphics[1]).toMatchObject({ d: 'M 0 0 L 40 0 L 40 40 Z', x: 150, width: 300 });
  });
});

describe('negative offsets', () => {
  it('scales them like the positive ones', () => {
    const out = scale({
      filters: [{ type: 'drawtext', values: { x: -40, y: '-50', shadowx: -2 } }],
      graphics: [{ type: 'underline', y: -10, clearance: -10 }],
      inputs: [{ name: 'a', type: 'image', options: { clip: { x: 0, y: -80, w: 100, h: 100 } } }],
    });

    expect(out.filters[0].values).toEqual({ x: -60, y: '-75', shadowx: -3 });
    expect(out.graphics[0]).toMatchObject({ y: -15, clearance: -15 });
    expect(out.inputs[0].options.clip).toEqual({ x: 0, y: -120, w: 150, h: 150 });
  });
});

describe('keep-aspect sentinels', () => {
  it('leaves -1 and -2 alone', () => {
    const out = scale({
      filters: [
        { type: 'scale', values: { w: 640, h: -2 } },
        { type: 'scale', values: { w: '-1', h: 100 } },
      ],
      inputs: [{ name: 'a', type: 'image', options: { scale: '640:-2' } }],
    });

    expect(out.filters[0].values).toEqual({ w: 960, h: -2 });
    expect(out.filters[1].values).toEqual({ w: '-1', h: 150 });
    expect(out.inputs[0].options.scale).toBe('960:-2');
  });
});

describe('more authored pixels', () => {
  it('scales camera x/y keyframes and the shake amplitude', () => {
    const out = scale({
      camera: {
        x: [
          { t: 0, v: 0 },
          { t: 2, v: 200 },
        ],
        y: [{ t: 0, v: -40 }],
        zoom: [{ t: 0, v: 1.2 }],
        shake: { amplitude: 6, frequency: 0.8 },
      },
    });

    expect(out.camera.x[1].v).toBe(300);
    expect(out.camera.y[0].v).toBe(-60);
    expect(out.camera.zoom[0].v).toBe(1.2);
    expect(out.camera.shake).toEqual({ amplitude: 9, frequency: 0.8 });
  });

  it('scales kinetic shadow, outline and sweep width', () => {
    const out = scale({
      kinetic: [
        { text: 'x', effect: { shadow: { dx: 4, dy: 4 }, outline: { width: 2 } }, fill: { sweep: { width: 100 } } },
      ],
    });

    expect(out.kinetic[0].effect).toEqual({ shadow: { dx: 6, dy: 6 }, outline: { width: 3 } });
    expect(out.kinetic[0].fill.sweep.width).toBe(150);
  });

  it('scales a zoom-through window like the kinetic block it matches', () => {
    const out = scale({
      transition: { type: 'zoom-through', through: { text: 'ZOOM', size: 300, x: 640, y: 'center' } },
    });

    expect(out.transition.through).toEqual({ text: 'ZOOM', size: 450, x: 960, y: 'center' });
  });

  it('scales global animations, the theme radius, stroke radius and mask feather', () => {
    const out = scaleAuthoredPixels(
      {
        global: { animations: [{ url: 'a.png', position: '10:20', scale: '100:-1' }], theme: { radius: 20 } },
        sections: [
          {
            name: 'a',
            type: 'color_background',
            graphics: [{ type: 'frame', radius: 16 }],
            inputs: [{ name: 'a', type: 'image', options: { mask: { feather: 8 } } }],
          },
        ],
      },
      1.5
    ) as any;

    expect(out.global.animations[0]).toMatchObject({ position: '15:30', scale: '150:-1' });
    expect(out.global.theme.radius).toBe(30);
    expect(out.sections[0].graphics[0].radius).toBe(24);
    expect(out.sections[0].inputs[0].options.mask.feather).toBe(12);
  });

  it('scales pure-constant expressions whole, and still leaves time alone', () => {
    const out = scale({
      filters: [{ type: 'drawtext', values: { fontsize: '2*40', x: '100*2', y: 'h-(t-0.5)*200' } }],
    });

    expect(out.filters[0].values).toEqual({ fontsize: '(2*40)*1.5', x: '(100*2)*1.5', y: 'h-(t-0.5)*200' });
  });
});

describe('engine defaults named in the descriptor', () => {
  it('gives a title card and a lower third without a reveal their default rise, with its travel', () => {
    const out = scale({ titleCard: { headline: { en: 'H' } }, lowerThird: { title: { en: 'T' } } });

    expect(out.titleCard.reveal).toEqual({ type: 'rise', distance: 90 });
    expect(out.lowerThird.reveal).toEqual({ type: 'rise', distance: 90 });
  });

  it('names the default text shadow and outline, and the default camera shake', () => {
    const out = scale({
      caption: { text: { en: 'c' }, effect: { shadow: true, outline: true } },
      camera: { preset: 'handheld' },
    });

    expect(out.caption.effect).toEqual({ shadow: { dx: 3, dy: 3 }, outline: { width: 3 } });
    expect(out.camera.shake).toEqual({ amplitude: 9 });
  });

  it('adds nothing at factor 1', () => {
    const plain = section({ titleCard: { headline: { en: 'H' } }, camera: { preset: 'handheld' } });

    expect(scaleAuthoredPixels(plain, 1)).toBe(plain);
  });
});

describe('caption presets', () => {
  const caption = { text: { en: 'Hello' } } as never;
  const values = (ctx: { scale: string; pixelFactor?: number }) =>
    captionToFilters(caption, ctx)[0].values as Record<string, unknown>;

  it('keeps the bar preset size, border and offset at factor 1', () => {
    expect(values({ scale: '1280:720' })).toMatchObject({ fontsize: 46, boxborderw: 18, y: '(h-text_h)-110' });
  });

  it('grows the preset size, box border and offset with the frame', () => {
    expect(values({ scale: '1920:1080', pixelFactor: 1.5 })).toMatchObject({
      fontsize: 69,
      boxborderw: 27,
      y: '(h-text_h)-165',
    });
  });

  it('leaves a host scale alone', () => {
    expect(values({ scale: '1920:1080' })).toMatchObject({ fontsize: 46, boxborderw: 18, y: '(h-text_h)-110' });
  });
});
