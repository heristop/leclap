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
});
