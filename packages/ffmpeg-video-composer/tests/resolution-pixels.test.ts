import { describe, it, expect } from 'vitest';
import { scaleAuthoredPixels } from '@/core/resolution-pixels';

const section = (extra: Record<string, unknown>) => ({ sections: [{ name: 'a', type: 'color_background', ...extra }] });
const first = (descriptor: unknown) => (descriptor as { sections: Array<Record<string, unknown>> }).sections[0];

describe('scaleAuthoredPixels', () => {
  it('returns the very same descriptor at factor 1', () => {
    const descriptor = section({ filters: [{ type: 'drawtext', values: { x: 10, fontsize: 40 } }] });

    expect(scaleAuthoredPixels(descriptor, 1)).toBe(descriptor);
  });

  it('does not mutate its input', () => {
    const descriptor = section({ filters: [{ type: 'drawtext', values: { x: 10, fontsize: 40 } }] });

    scaleAuthoredPixels(descriptor, 1.5);

    expect(first(descriptor).filters).toEqual([{ type: 'drawtext', values: { x: 10, fontsize: 40 } }]);
  });

  it('scales a drawtext in size, position, outline and shadow', () => {
    const out = scaleAuthoredPixels(
      section({
        filters: [
          {
            type: 'drawtext',
            values: { text: 'Hi', x: 80, y: '(h-text_h)/2+72', fontsize: 40, borderw: 2, shadowx: 3, boxborderw: 22 },
          },
        ],
      }),
      1.5
    );

    expect(first(out).filters).toEqual([
      {
        type: 'drawtext',
        values: { text: 'Hi', x: 120, y: '(h-text_h)/2+108', fontsize: 60, borderw: 3, shadowx: 5, boxborderw: 33 },
      },
    ]);
  });

  it('keeps ratios, centring divisors, time and unknown expressions untouched', () => {
    const out = scaleAuthoredPixels(
      section({
        filters: [
          { type: 'drawtext', values: { x: '(w-text_w)/2', y: 'h-(t-0.5)*200', fontsize: 'h/20', borderw: '1.4' } },
        ],
      }),
      1.5
    );

    expect(first(out).filters).toEqual([
      { type: 'drawtext', values: { x: '(w-text_w)/2', y: 'h-(t-0.5)*200', fontsize: 'h/20', borderw: 2.1 } },
    ]);
  });

  it('scales a half-frame literal that centres text, but not the 2 it divides by', () => {
    const out = scaleAuthoredPixels(
      section({
        filters: [
          { type: 'drawtext', values: { x: '(640-text_w)/2', y: '(h-text_h)/2' } },
          { type: 'drawtext', values: { x: '640 + (640-text_w)/2', y: 'h*0.5-20' } },
          { type: 'drawtext', values: { x: '1280/2-text_w/2', y: 'min(100,h)' } },
        ],
      }),
      1.5
    );

    expect(first(out).filters).toEqual([
      { type: 'drawtext', values: { x: '(960-text_w)/2', y: '(h-text_h)/2' } },
      { type: 'drawtext', values: { x: '960 + (960-text_w)/2', y: 'h*0.5-30' } },
      { type: 'drawtext', values: { x: '1920/2-text_w/2', y: 'min(100,h)' } },
    ]);
  });

  it('scales drawbox geometry but leaves a keep-aspect -1 alone', () => {
    const out = scaleAuthoredPixels(
      section({
        filters: [
          { type: 'drawbox', values: { x: 0, y: 'ih-330', w: 'iw', h: 120, t: 'fill', color: 'black' } },
          { type: 'scale', values: { w: 84, h: -1 } },
        ],
      }),
      1.5
    );

    expect(first(out).filters).toEqual([
      { type: 'drawbox', values: { x: 0, y: 'ih-495', w: 'iw', h: 180, t: 'fill', color: 'black' } },
      { type: 'scale', values: { w: 126, h: -1 } },
    ]);
  });

  it('scales kinetic copy, reveals and exits', () => {
    const out = scaleAuthoredPixels(
      section({ kinetic: [{ text: 'X', size: 100, x: 96, y: 'center', maxWidth: 800, reveal: { distance: 60 } }] }),
      1.5
    );

    expect(first(out).kinetic).toEqual([
      { text: 'X', size: 150, x: 144, y: 'center', maxWidth: 1200, reveal: { distance: 90 } },
    ]);
  });

  it('scales px graphics but not fractions, and leaves fx primitives to their own scaling', () => {
    const out = scaleAuthoredPixels(
      section({
        graphics: [
          { type: 'underline', x: 100, y: 400, width: 300, thickness: 6 },
          { type: 'panel', x: 0, y: 250, width: 0.5, height: 220 },
          { type: 'fx', primitive: 'grain', size: 2, target: { x: 40, y: 'ih*0.5', w: 200, h: 'ih*0.25', radius: 20 } },
        ],
      }),
      1.5
    );

    expect(first(out).graphics).toEqual([
      { type: 'underline', x: 150, y: 600, width: 450, thickness: 9 },
      { type: 'panel', x: 0, y: 375, width: 0.5, height: 330 },
      { type: 'fx', primitive: 'grain', size: 2, target: { x: 60, y: 'ih*0.5', w: 300, h: 'ih*0.25', radius: 30 } },
    ]);
  });

  it('scales overlay input boxes, positions and motion distance', () => {
    const out = scaleAuthoredPixels(
      section({
        inputs: [
          {
            width: 900,
            height: 80,
            options: {
              position: '100:200',
              scale: '640:360',
              motion: { distance: 24 },
              animate: {
                x: [
                  { t: 0, v: '+80' },
                  { t: 1, v: 20 },
                ],
                opacity: [{ t: 0, v: 0.5 }],
              },
            },
          },
        ],
      }),
      1.5
    );

    expect(first(out).inputs).toEqual([
      {
        width: 1350,
        height: 120,
        options: {
          position: '150:300',
          scale: '960:540',
          motion: { distance: 36 },
          animate: {
            x: [
              { t: 0, v: '+120' },
              { t: 1, v: 30 },
            ],
            opacity: [{ t: 0, v: 0.5 }],
          },
        },
      },
    ]);
  });

  it('scales title card and caption size overrides, the layout divider and the watermark margin', () => {
    const out = scaleAuthoredPixels(
      {
        global: { watermark: { image: 'a.png', margin: 24, scale: 0.1 }, overlays: [{ text: 'B', size: 32 }] },
        sections: [
          {
            name: 'a',
            type: 'color_background',
            titleCard: { headline: 'H', headlineStyle: { fontsize: 96 }, reveal: { distance: 32 } },
            caption: { text: 'c', fontsize: 60 },
            layout: { divider: { width: 6 } },
            options: { layers: [{ x: 76, y: 80, w: 96, h: 'ih' }] },
          },
        ],
      },
      1.5
    ) as { global: Record<string, unknown>; sections: Array<Record<string, unknown>> };

    expect(out.global).toEqual({
      watermark: { image: 'a.png', margin: 36, scale: 0.1 },
      overlays: [{ text: 'B', size: 48 }],
    });
    expect(out.sections[0]).toMatchObject({
      titleCard: { headlineStyle: { fontsize: 144 }, reveal: { distance: 48 } },
      caption: { fontsize: 90 },
      layout: { divider: { width: 9 } },
      options: { layers: [{ x: 114, y: 120, w: 144, h: 'ih' }] },
    });
  });

  it('scales path graphics drawn in px: points, shapes, dashes, the head and the stroke', () => {
    const out = scaleAuthoredPixels(
      section({
        graphics: [
          {
            type: 'path',
            points: [
              [180, 150],
              [1120, 600],
            ],
            thickness: 4,
            dash: [10, 6],
            head: { size: 26, color: '#fff' },
          },
          { type: 'path', shape: { type: 'circle', cx: 580, cy: 390, r: 48, start: -90 }, thickness: 6 },
          { type: 'path', d: 'M 10 20 L 30.5 40 H 60 Z', thickness: 2 },
          {
            type: 'path',
            target: { x: 0, y: 0, w: 100, h: 100 },
            points: [
              [0.1, 0.2],
              [0.9, 0.8],
            ],
          },
        ],
      }),
      1.5
    );

    expect(first(out).graphics).toEqual([
      {
        type: 'path',
        points: [
          [270, 225],
          [1680, 900],
        ],
        thickness: 6,
        dash: [15, 9],
        head: { size: 39, color: '#fff' },
      },
      { type: 'path', shape: { type: 'circle', cx: 870, cy: 585, r: 72, start: -90 }, thickness: 9 },
      { type: 'path', d: 'M 15 30 L 45.75 60 H 90 Z', thickness: 3 },
      {
        type: 'path',
        target: { x: 0, y: 0, w: 150, h: 150 },
        points: [
          [0.1, 0.2],
          [0.9, 0.8],
        ],
      },
    ]);
  });

  it('keeps an html layer in its authored box (its CSS is in px), places it and grows the drawn box', () => {
    const out = scaleAuthoredPixels(
      section({
        inputs: [
          {
            type: 'html',
            html: '<b>x</b>',
            css: 'b { font-size: 26px }',
            width: 520,
            height: 48,
            options: { position: '64:48' },
          },
        ],
      }),
      1.5
    );

    expect(first(out).inputs).toEqual([
      {
        type: 'html',
        html: '<b>x</b>',
        css: 'b { font-size: 26px }',
        width: 520,
        height: 48,
        options: { position: '96:72', scale: '780:72' },
      },
    ]);
  });

  it('gives a reveal, exit or overlay motion that travels the default 60 px a distance that grows', () => {
    const out = scaleAuthoredPixels(
      section({
        filters: [
          { type: 'drawtext', values: { x: 0 }, reveal: 'rise', exit: { type: 'slide-left', after: 2 } },
          { type: 'drawtext', values: { x: 0 }, reveal: { type: 'fade' }, exit: { type: 'rise', distance: 20 } },
        ],
        inputs: [{ name: 'a', type: 'image', options: { motion: 'slide-right' } }],
      }),
      1.5
    );

    expect(first(out).filters).toEqual([
      {
        type: 'drawtext',
        values: { x: 0 },
        reveal: { type: 'rise', distance: 90 },
        exit: { type: 'slide-left', after: 2, distance: 90 },
      },
      { type: 'drawtext', values: { x: 0 }, reveal: { type: 'fade' }, exit: { type: 'rise', distance: 30 } },
    ]);
    expect(first(out).inputs).toEqual([
      { name: 'a', type: 'image', options: { motion: { type: 'slide-right', distance: 90 } } },
    ]);
  });
});
