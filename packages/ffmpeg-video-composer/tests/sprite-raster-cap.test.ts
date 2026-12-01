import { describe, expect, it } from 'vitest';
import {
  parseSpriteUrl,
  rasterSource,
  spriteUrl,
  RASTER_CAP_CRISP,
  RASTER_CAP_SOFT,
} from '@/editor/presets/fx-sprites';
import { engineGraph, renderFilterGraph } from '@/editor/utils/filter-graph';
import type { SpriteSpec } from '@/editor/presets/fx-sprite-shapes';

const ring = (side: number): SpriteSpec => ({
  kind: 'ring',
  w: side,
  h: side,
  radius: side / 2.03,
  stroke: 10,
  halo: 12,
  color: 'ff8aae',
});

describe('the size a sprite is rasterised at', () => {
  it('keeps a sprite under its cap exactly as it was: same URL, no upscale', () => {
    for (const side of [200, 1000, RASTER_CAP_SOFT]) {
      // `hold`: read once and repeated by the graph (a `loop` filter), never an endless `-loop 1` demuxer.
      expect(rasterSource(ring(side))).toEqual({ url: spriteUrl(ring(side)), still: true, hold: true });
    }
  });

  it('rasterises a big soft sprite at the cap and says what to scale it back to', () => {
    const source = rasterSource(ring(5922));
    const spec = parseSpriteUrl(source.url) as SpriteSpec;

    expect(Math.max(spec.w, spec.h)).toBeLessThanOrEqual(RASTER_CAP_SOFT);
    expect(source.scaleTo).toBe('5922:5922');
    // Its geometry shrinks with it: the ring is the same shape, smaller.
    expect(spec.radius).toBeCloseTo((5922 / 2.03) * (spec.w / 5922), 0);
    expect(spec.stroke).toBeLessThan(10);
  });

  it('lets a crisp mask sprite go further than a soft one, and caps it too', () => {
    const mask = (side: number): SpriteSpec => ({ kind: 'mask', w: side, h: side, radius: 40 });

    expect(rasterSource(mask(RASTER_CAP_CRISP)).scaleTo).toBeUndefined();
    expect(rasterSource(mask(1600)).scaleTo).toBeUndefined();
    expect(rasterSource(mask(5000)).scaleTo).toBe('5000:5000');
  });

  it('keeps the aspect of a non-square sprite and does not scale angles or peaks', () => {
    const source = rasterSource({ kind: 'band', w: 4000, h: 2000, width: 400, tilt: 20, peak: 0.5, profile: 'soft' });
    const spec = parseSpriteUrl(source.url) as SpriteSpec;

    expect(spec.w / spec.h).toBeCloseTo(2, 1);
    expect(spec.tilt).toBe(20);
    expect(spec.peak).toBe(0.5);
    expect(source.scaleTo).toBe('4000:2000');
  });

  it('never leaves a sprite URL the parser refuses (the 4k ring that reached getInfoAsync)', () => {
    expect(parseSpriteUrl(spriteUrl(ring(5922)))).toBeNull();
    expect(parseSpriteUrl(rasterSource(ring(5922)).url)).not.toBeNull();
  });
});

describe('a sprite input in a sub-graph', () => {
  const chains = () =>
    engineGraph([{ inputs: ['input:fx0_ring'], filters: [{ type: 'format', value: 'rgba' }], outputs: ['ringout'] }]);
  const render = (prep?: { hold: boolean; scaleTo?: string }) =>
    renderFilterGraph(
      chains(),
      (filter) => `${filter.type}=${filter.value}`,
      (key) => (key === 'fx0_ring' ? 3 : undefined),
      (key) => (key === 'fx0_ring' ? prep : undefined)
    );

  it('is unchanged when the input is neither held nor capped', () => {
    expect(render()).toBe('[3:v]format=rgba[ringout]');
  });

  it('holds a still: one decoded frame repeated by the graph, so nothing is read ahead of what is consumed', () => {
    expect(render({ hold: true })).toMatch(
      /^\[3:v\]loop=loop=-1:size=1\[fx0_ring_up_[a-z0-9]+\];\[fx0_ring_up_[a-z0-9]+\]format=rgba\[ringout\]$/
    );
  });

  it('scales a capped sprite back to its authored size once, before it is held', () => {
    expect(render({ hold: true, scaleTo: '5922:5922' })).toMatch(
      /^\[3:v\]scale=5922:5922:flags=bicubic,loop=loop=-1:size=1\[fx0_ring_up_[a-z0-9]+\];\[fx0_ring_up_[a-z0-9]+\]format=rgba\[ringout\]$/
    );
  });
});
