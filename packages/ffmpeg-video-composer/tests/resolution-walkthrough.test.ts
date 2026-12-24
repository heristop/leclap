import { describe, expect, it } from 'vitest';
import type { TemplateDescriptor } from '@/schemas/template.schemas';
import { walkthroughRect } from '@/core/layout/walkthrough-geometry';
import { scaleAuthoredPixels, type PixelOffset } from '@/core/resolution-pixels';
import type { WalkthroughLayout } from '@/schemas/layout-walkthrough.schemas';
import { validateLayouts } from '@/services/layout-validation';

// The walkthrough pane is authored in the same px as the captions under it (packages/leclap-creative-kit,
// evidence-walkthrough), so it grows with `global.resolution` by the same factor: a pane left at its 720p
// margins on a 1080p frame covers the step caption.

const GEOMETRY = { padding: 32, top: 152, bottom: 124 };

type Layout = Partial<WalkthroughLayout> & Record<string, unknown>;

function scaled(layout: Layout, factor: number, offset?: PixelOffset): WalkthroughLayout {
  const descriptor = { sections: [{ layout: { type: 'walkthrough', source: 'capture', ...layout } }] };

  return scaleAuthoredPixels(descriptor, factor, offset).sections[0].layout as unknown as WalkthroughLayout;
}

describe('the walkthrough layout at a bigger resolution', () => {
  it('keeps the pane where it sits at 720p, only larger', () => {
    const at720 = walkthroughRect(scaled({ geometry: GEOMETRY }, 1), { w: 1280, h: 720 });
    const at1080 = walkthroughRect(scaled({ geometry: GEOMETRY }, 1.5), { w: 1920, h: 1080 });

    expect(at720).toEqual({ x: 32, y: 152, w: 1216, h: 444 });
    expect(at1080).toEqual({ x: 48, y: 228, w: 1824, h: 666 });
  });

  it('scales the corner radius, of a fixed pane too', () => {
    expect(scaled({ geometry: { ...GEOMETRY, radius: 18 } }, 1.5).geometry?.radius).toBe(27);
    expect(scaled({ geometry: { pane: [288, 616], radius: 18 } }, 1.5).geometry?.radius).toBe(27);
    expect(scaled({ geometry: GEOMETRY }, 1.5).geometry?.radius).toBeUndefined();
  });

  it('scales a fixed pane', () => {
    const layout = scaled({ geometry: { ...GEOMETRY, top: 84, pane: [288, 616] } }, 1.5);

    expect(walkthroughRect(layout, { w: 1920, h: 1080 })).toEqual({ x: 48, y: 126, w: 432, h: 924 });
  });

  it('follows the authored frame when it is centred inside another one', () => {
    // 1280x720 fitted in 1680x720 (cinema): 200 px on each side.
    const offset = { x: 200, y: 0 };
    const frame = { w: 1680, h: 720 };

    expect(walkthroughRect(scaled({ geometry: GEOMETRY }, 1, offset), frame)).toEqual({
      x: 232,
      y: 152,
      w: 1216,
      h: 444,
    });
    expect(walkthroughRect(scaled({ geometry: { pane: [1280, 720] } }, 1, offset), frame)).toEqual({
      x: 200,
      y: 0,
      w: 1280,
      h: 720,
    });
  });

  it('still fills the frame without geometry', () => {
    const layout = scaled({}, 1.5, { x: 200, y: 0 });

    expect(walkthroughRect(layout, { w: 1920, h: 1080 })).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
  });

  it('scales the pixels of the focus mark, never the regions, which are capture pixels', () => {
    const steps = [{ at: 1, rect: { x: 100, y: 200, w: 300, h: 60 } }];
    const { focus } = scaled(
      {
        focus: { style: 'spotlight', look: 'ring', steps, thickness: 4, padding: 20, radius: 10, feather: 8, dim: 0.4 },
      },
      1.5
    );

    expect(focus).toMatchObject({
      steps,
      thickness: 6,
      padding: 30,
      radius: 15,
      feather: 12,
      ring: { width: 3 },
      dim: 0.4,
    });
  });

  it('scales the default stroke and the defaults of a look', () => {
    const steps = [{ at: 1 }];

    expect(scaled({ focus: { style: 'highlight', steps } }, 2).focus).toMatchObject({ thickness: 6 });
    expect(scaled({ focus: { style: 'spotlight', look: 'rounded', steps } }, 2).focus).toMatchObject({
      radius: 28,
      feather: 20,
    });
    expect(scaled({ focus: { style: 'spotlight', steps } }, 2).focus).not.toHaveProperty('radius');
  });

  it('leaves a comparison alone: its geometry already scales with the frame', () => {
    const layout = { type: 'comparison', geometry: { padding: 32, gap: 24, top: 100 } };
    const out = scaleAuthoredPixels({ sections: [{ layout }] }, 1.5);

    expect(out.sections[0].layout).toEqual(layout);
  });

  it('refuses at 1080p the geometry it refuses at 720p', () => {
    const codes = (resolution: string) =>
      validateLayouts({
        global: { resolution },
        sections: [
          {
            name: 'walk',
            type: 'color_background',
            options: { duration: 2 },
            layout: { type: 'walkthrough', source: 'capture.webm', geometry: { top: 400, bottom: 400 } },
          },
        ],
      } as unknown as TemplateDescriptor).map((error) => error.code);

    expect(codes('720p')).toEqual(['walkthrough_pane_collapsed']);
    expect(codes('1080p')).toEqual(['walkthrough_pane_collapsed']);
  });
});
