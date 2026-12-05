import { describe, expect, it } from 'vitest';
import {
  cursorSpriteImage,
  cursorSpriteLayout,
  cursorSpriteUrl,
  parseCursorSpriteUrl,
  type CursorSpriteSpec,
} from '@/editor/presets/cursor-sprite';
import { generatedImage, isGeneratedUrl } from '@/editor/presets/generated-images';

// The built-in cursor skins, rasterised at compile time at their on-screen size with the rim and the shadow baked in:
// pure arithmetic, so a phone, a browser and Node write the same bytes.

const ARROW: CursorSpriteSpec = { skin: 'arrow', scale: 1, color: '111111', outline: 'ffffff', shadow: true };

function pixel(spec: CursorSpriteSpec, x: number, y: number): number[] {
  const image = cursorSpriteImage(spec);
  const at = (y * image.width + x) * 4;

  return Array.from(image.data.subarray(at, at + 4));
}

describe('cursor sprite', () => {
  it('has even sides and its hotspot on the tip of the arrow, the finger of the hand, the centre of the dot', () => {
    for (const skin of ['arrow', 'hand', 'dot'] as const) {
      const layout = cursorSpriteLayout({ ...ARROW, skin });

      expect(layout.w % 2).toBe(0);
      expect(layout.h % 2).toBe(0);
      expect(layout.hx).toBeGreaterThan(0);
      expect(layout.hx).toBeLessThan(layout.w);
      expect(layout.hy).toBeLessThan(layout.h);
    }

    const dot = cursorSpriteLayout({ ...ARROW, skin: 'dot', shadow: false });

    expect(dot.hx).toBeCloseTo(dot.w / 2, 0);
    expect(dot.hy).toBeCloseTo(dot.h / 2, 0);
  });

  it('is about 24 px tall at scale 1 and grows with the scale', () => {
    const one = cursorSpriteLayout({ ...ARROW, shadow: false });
    const two = cursorSpriteLayout({ ...ARROW, shadow: false, scale: 2 });

    expect(one.h).toBeGreaterThanOrEqual(22);
    expect(one.h).toBeLessThanOrEqual(28);
    expect(two.h).toBeGreaterThan(one.h * 1.8);
  });

  it('draws a dark body inside a white rim, over a soft shadow, on a transparent ground', () => {
    const layout = cursorSpriteLayout(ARROW);
    const body = pixel(ARROW, Math.round(layout.hx + 3), Math.round(layout.hy + 10));
    // Just outside the tip: the rim.
    const tip = pixel(ARROW, Math.round(layout.hx) - 1, Math.round(layout.hy) - 1);
    const corner = pixel(ARROW, layout.w - 1, 0);

    expect(body[3]).toBe(255);
    expect(body.slice(0, 3).every((c) => c < 40)).toBe(true);
    expect(tip.slice(0, 3).every((c) => c > 200)).toBe(true);
    expect(corner[3]).toBe(0);

    // Below the tail, outside the rim: only the shadow, black and translucent.
    const image = cursorSpriteImage(ARROW);
    const shadowed = Array.from({ length: image.width * image.height }, (_, i) => i).filter((i) => {
      const a = image.data[i * 4 + 3];

      return a > 10 && a < 120 && image.data[i * 4] < 30;
    });

    expect(shadowed.length).toBeGreaterThan(10);
  });

  it('draws no shadow when switched off', () => {
    const image = cursorSpriteImage({ ...ARROW, shadow: false });
    const faint = Array.from({ length: image.width * image.height }, (_, i) => image.data[i * 4 + 3]).filter(
      (a) => a > 0 && a < 255
    );

    // Only the anti-aliased edge of the rim is partly transparent.
    expect(faint.length).toBeLessThan(image.width * 4);
  });

  it('is deterministic, and its URL round-trips', () => {
    expect(cursorSpriteImage(ARROW).data).toEqual(cursorSpriteImage({ ...ARROW }).data);

    const url = cursorSpriteUrl({ ...ARROW, scale: 0.6667 });

    expect(url).toBe('cursor:skin=arrow,s=0.667,c=111111,o=ffffff,sh=1');
    expect(parseCursorSpriteUrl(url)).toEqual({ ...ARROW, scale: 0.667 });
    expect(parseCursorSpriteUrl('cursor:skin=lasso,s=1,c=111111,o=ffffff,sh=1')).toBeNull();
    expect(parseCursorSpriteUrl('cursor:skin=arrow,s=99,c=111111,o=ffffff,sh=1')).toBeNull();
  });

  it('is a generated image the asset stage writes', () => {
    const url = cursorSpriteUrl(ARROW);
    const generated = generatedImage(url);

    expect(isGeneratedUrl(url)).toBe(true);
    expect(generated?.name).toMatch(/^cursor-arrow-[0-9a-f]{8}\.png$/);
    expect(Array.from(generated?.produce().subarray(1, 4) ?? [])).toEqual([0x50, 0x4e, 0x47]);
  });

  it('keeps the ripple ring a fine line at any scale: its visible band stays a few pixels wide', () => {
    for (const scale of [1, 3, 6]) {
      const spec: CursorSpriteSpec = { skin: 'ring', scale, color: '7c83fd', outline: 'ffffff', shadow: false };
      const image = cursorSpriteImage(spec);
      const layout = cursorSpriteLayout(spec);
      // Along the row through the centre, from the centre out to the right edge.
      const band = Array.from(
        { length: image.width - layout.hx },
        (_, i) => image.data[(layout.hy * image.width + layout.hx + i) * 4 + 3]
      ).filter((alpha) => alpha > 64).length;

      expect(band, `scale ${scale}`).toBeLessThanOrEqual(6);
      expect(band).toBeGreaterThanOrEqual(2);
    }
  });

  describe('skins', () => {
    const SKINS = ['arrow', 'arrow-light', 'arrow-bold', 'arrow-sketch', 'hand', 'dot', 'ibeam'] as const;
    // The share of opaque pixels whose colour is the rim's: how much outline a skin shows.
    function rimShare(spec: CursorSpriteSpec): number {
      const image = cursorSpriteImage(spec);
      let [rim, body] = [0, 0];

      for (let i = 0; i < image.data.length; i += 4) {
        if (image.data[i + 3] < 250) continue;

        if (image.data[i] < 64) rim += 1;

        if (image.data[i] > 192) body += 1;
      }

      return rim / (rim + body);
    }

    it('round-trips every skin through its URL, at every clamped size', () => {
      for (const skin of SKINS) {
        for (const scale of [0.75, 1, 4, 8]) {
          const spec = { ...ARROW, skin, scale };

          expect(parseCursorSpriteUrl(cursorSpriteUrl(spec))).toEqual(spec);
          expect(cursorSpriteImage(spec).data.length).toBeGreaterThan(0);
        }
      }
    });

    it('puts the I-beam hotspot at its centre and the arrows on their tip', () => {
      const ibeam = cursorSpriteLayout({ ...ARROW, skin: 'ibeam', shadow: false });

      expect(ibeam.hx).toBeCloseTo(ibeam.w / 2, 0);
      expect(ibeam.hy).toBeCloseTo(ibeam.h / 2, 0);

      for (const skin of ['arrow-light', 'arrow-bold', 'arrow-sketch'] as const) {
        const tip = cursorSpriteLayout({ ...ARROW, skin, shadow: false });
        const pad = cursorSpriteLayout({ ...ARROW, skin: 'arrow', shadow: false });

        expect(tip.hx).toBeLessThan(tip.w / 3);
        expect(tip.hy).toBeLessThan(tip.h / 4);
        expect(tip.hx).toBeGreaterThanOrEqual(pad.hx);
      }
    });

    it('draws the bold arrow larger, with a much thicker outline', () => {
      const light = { ...ARROW, color: 'ffffff', outline: '111111', shadow: false };
      const plain = cursorSpriteLayout({ ...light, skin: 'arrow' });
      const bold = cursorSpriteLayout({ ...light, skin: 'arrow-bold' });

      expect(bold.h).toBeGreaterThan(plain.h * 1.2);
      expect(rimShare({ ...light, skin: 'arrow-bold', scale: 2 })).toBeGreaterThan(
        1.5 * rimShare({ ...light, skin: 'arrow-light', scale: 2 })
      );
    });

    it('draws the sketch arrow with an uneven, deterministic ink line', () => {
      const sketch = { ...ARROW, skin: 'arrow-sketch' as const, color: 'ffffff', outline: '1d1d1f', scale: 3 };
      const plain = { ...sketch, skin: 'arrow-light' as const };

      expect(cursorSpriteImage(sketch).data).toEqual(cursorSpriteImage(sketch).data);
      expect(cursorSpriteImage(sketch).data).not.toEqual(cursorSpriteImage(plain).data);
      expect(Math.abs(rimShare(sketch) - rimShare(plain))).toBeGreaterThan(0.01);
    });
  });

  describe('supersampled grid (#259)', () => {
    it('draws a gridded sprite at its full scale with a transparent margin of two grid cells, sides a multiple of 2 grids', () => {
      for (const skin of ['arrow', 'hand', 'dot', 'ibeam'] as const) {
        for (const shadow of [true, false]) {
          const spec: CursorSpriteSpec = { ...ARROW, skin, shadow, scale: 4, grid: 4 };
          const plain = cursorSpriteLayout({ ...spec, grid: undefined });
          const layout = cursorSpriteLayout(spec);
          const image = cursorSpriteImage(spec);

          expect(layout.w % 8).toBe(0);
          expect(layout.h % 8).toBe(0);
          expect(layout.hx).toBeCloseTo(plain.hx + 8, 6);
          expect(layout.hy).toBeCloseTo(plain.hy + 8, 6);

          const margin = Array.from({ length: layout.w * layout.h }, (_, i) => [i % layout.w, Math.floor(i / layout.w)])
            .filter(([x, y]) => x < 8 || y < 8 || x >= layout.w - 8 || y >= layout.h - 8)
            .map(([x, y]) => image.data[(y * layout.w + x) * 4 + 3]);

          expect(Math.max(...margin)).toBe(0);
        }
      }
    });

    it('round-trips a grid in its URL, leaves a plain URL unchanged, and caps the scale at 8 per grid', () => {
      const spec: CursorSpriteSpec = { ...ARROW, scale: 30, grid: 4 };

      expect(cursorSpriteUrl(ARROW)).not.toContain('g=');
      expect(cursorSpriteUrl(spec)).toContain(',g=4');
      expect(parseCursorSpriteUrl(cursorSpriteUrl(spec))).toEqual(spec);
      expect(parseCursorSpriteUrl(cursorSpriteUrl({ ...spec, scale: 33 }))).toBeNull();
      expect(parseCursorSpriteUrl(cursorSpriteUrl({ ...spec, grid: 3 }))).toBeNull();
      expect(parseCursorSpriteUrl(cursorSpriteUrl({ ...ARROW, scale: 9 }))).toBeNull();
      expect(isGeneratedUrl(cursorSpriteUrl(spec))).toBe(true);
      expect(generatedImage(cursorSpriteUrl(spec))).not.toBeNull();
    });
  });
});
