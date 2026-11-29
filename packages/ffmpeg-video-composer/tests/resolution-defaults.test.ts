import { describe, expect, it } from 'vitest';
import type { Filter, Section } from '@/core/types';
import { graphicToFilters } from '@/editor/presets/graphics';
import type { Graphic } from '@/schemas/graphics.schemas';
import { watermarkToAnimation } from '@/editor/presets/watermark';
import { lowerStroke } from '@/editor/presets/stroke-graphics';
import type { StrokeRequest, SugarContext } from '@/editor/presets/sugar-context';

function context(scale: string, pixelFactor?: number): SugarContext {
  return {
    duration: 3,
    scale,
    pixelFactor,
    fps: 30,
    isVideo: false,
    motion: { energy: 1, seedFor: () => 1, resolveText: () => '' },
    masks: {
      available: true,
      input: (key) => `input:${key}`,
      color: (color) => color,
      warn: () => undefined,
      has: () => true,
      strokes: lowerStroke,
    },
  };
}

function drawboxes(filters: Filter[]): Array<Record<string, string>> {
  const all = filters.flatMap((f) => (f.type === 'graph' ? (f.graph ?? []).flatMap((c) => c.filters) : [f]));

  return all.filter((f) => f.type === 'drawbox').map((f) => f.values as Record<string, string>);
}

function lower(graphic: Record<string, unknown>, scale: string, pixelFactor?: number): Filter[] {
  const section = {
    name: 's',
    type: 'color_background',
    options: { backgroundColor: '#121826' },
  } as unknown as Section;
  const request = {
    graphic,
    at: 0.3,
    seed: 11,
    index: 0,
    section,
    ctx: context(scale, pixelFactor),
  } as unknown as StrokeRequest;

  return lowerStroke(request) ?? [];
}

// The thickest drawbox side of the settled stroke: its thickness, whatever the orientation of the stroke.
function thickness(filters: Filter[]): number {
  return Math.max(...drawboxes(filters).map((box) => Math.min(Number(box.w), Number(box.h))));
}

describe('stroke defaults at 1080p', () => {
  it('draws the default underline, frame and corners thicker with the frame', () => {
    for (const type of ['underline', 'frame', 'corners']) {
      const [low, high] = [lower({ type }, '1280:720'), lower({ type }, '1920:1080', 1.5)];

      // Strokes draw on even pixels (4:2:0 chroma), so 1.5x lands within one pixel of it.
      expect(Math.abs(thickness(high) - thickness(low) * 1.5), type).toBeLessThanOrEqual(1);
    }
  });

  it('insets a default frame by a size that grows with the frame', () => {
    const left = (filters: Filter[]) => Math.min(...drawboxes(filters).map((box) => Number(box.x)));

    expect(left(lower({ type: 'frame' }, '1280:720'))).toBe(48);
    expect(left(lower({ type: 'frame' }, '1920:1080', 1.5))).toBe(72);
  });
});

describe('graphics defaults at 1080p', () => {
  const boxHeights = (filters: Filter[]) => [
    ...new Set(filters.filter((f) => f.type === 'drawbox').map((f) => f.values?.h)),
  ];

  it('draws a default progress bar thicker with the frame', () => {
    const [low, high] = [
      graphicToFilters({ type: 'progress', duration: 1 } as Graphic, { width: 1280, height: 720, fps: 10 }),
      graphicToFilters({ type: 'progress', duration: 1 } as Graphic, {
        width: 1920,
        height: 1080,
        fps: 10,
        pixelFactor: 1.5,
      }),
    ];

    expect(boxHeights(low)).toEqual(['8']);
    expect(boxHeights(high)).toEqual(['12']);
  });

  it('blurs a default focus pull by a radius that grows with the frame', () => {
    const sigma = (width: number, height: number, pixelFactor?: number) =>
      Math.max(
        ...graphicToFilters({ type: 'focus', direction: 'out', at: 0, duration: 1 } as Graphic, {
          width,
          height,
          fps: 10,
          pixelFactor,
        }).map((f) => Number((f.values as { sigma?: string } | undefined)?.sigma))
      );

    expect(sigma(1280, 720)).toBe(24);
    expect(sigma(1920, 1080, 1.5)).toBe(36);
  });
});

describe('watermark default margin', () => {
  it('insets the default 24 px as the frame grows', () => {
    const watermark = { url: 'logo.png', position: 'bottom-right' as const };

    expect(watermarkToAnimation(watermark, '1280:720').position).toBe('W-w-24:H-h-24');
    expect(watermarkToAnimation(watermark, '1920:1080', 1.5).position).toBe('W-w-36:H-h-36');
  });
});

describe('a host-chosen scale keeps every default as it was', () => {
  it('draws strokes, a progress bar and the watermark margin unchanged on a 1920x1080 host scale', () => {
    expect(thickness(lower({ type: 'underline' }, '1920:1080'))).toBe(
      thickness(lower({ type: 'underline' }, '1280:720'))
    );
    expect(Math.min(...drawboxes(lower({ type: 'frame' }, '1920:1080')).map((box) => Number(box.x)))).toBe(48);
    expect(watermarkToAnimation({ url: 'l.png' }, '1920:1080').position).toBe('W-w-24:H-h-24');
  });
});
