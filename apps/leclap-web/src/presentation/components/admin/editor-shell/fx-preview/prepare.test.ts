// Parameters → drawing: each graphic's painter carries the engine plan the render uses, so a tweak in the
// effect panel moves what the canvas draws the same way it moves the render.
import { describe, expect, it } from 'vitest';
import type { Graphic } from 'ffmpeg-video-composer/src/schemas/graphics.schemas.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import type { FxEffectName } from 'ffmpeg-video-composer/src/schemas/fx-primitives.schemas.ts';
import type { OutlineRequest } from 'ffmpeg-video-composer/src/editor/presets/stroke-kit.ts';
import { bandOf } from 'ffmpeg-video-composer/src/editor/presets/fx-sheen.ts';
import { planOf as ripplePlan, ringWindow } from 'ffmpeg-video-composer/src/editor/presets/fx-ripple.ts';
import { planOf as glintPlan } from 'ffmpeg-video-composer/src/editor/presets/fx-glint.ts';
import { bokehField } from 'ffmpeg-video-composer/src/editor/presets/fx-particles.ts';
import { chromaticRuns } from 'ffmpeg-video-composer/src/editor/presets/fx-chromatic.ts';
import { mosaicRuns } from 'ffmpeg-video-composer/src/editor/presets/fx-mosaic.ts';
import { strobePlan } from 'ffmpeg-video-composer/src/editor/presets/fx-strobe.ts';
import { newSection, type EditorSection } from '../../templateEditorModel';
import { previewFxContext, type PreviewEnv } from './fx-context';
import { preparePainter } from './prepare';
import { sheenAlong } from './paint-light';
import { passStarts, ringAt, starScale } from './paint-marks';
import { particleAt } from './paint-texture';
import { splitAt } from './paint-chromatic';
import { blockAt } from './paint-mosaic';
import { fisheyeGrid } from './paint-fisheye';
import { pulseAt } from './paint-strobe';
import { outlineBox, sampleAt, strokeRequest, type StrokeGraphic } from './paint-stroke';

function section(): EditorSection {
  return {
    ...newSection('color'),
    color: '#101020',
    layers: [{ color: '#101020' }, { color: '#30306a', x: 320, y: 144, w: 640, h: 432 }],
  } as EditorSection;
}

const env = (overrides: Partial<PreviewEnv> = {}): PreviewEnv => ({
  orientation: 'landscape',
  section: section(),
  sectionIndex: 0,
  sectionSeconds: 6,
  reduced: false,
  ...overrides,
});

function context<N extends FxEffectName = 'sheen'>(fields: Record<string, unknown>, e = env()): FxContext<N> {
  return previewFxContext({ type: 'fx', ...fields } as Graphic, 0, e) as unknown as FxContext<N>;
}

describe('preparePainter', () => {
  it('outlines a card target, loops the effect window and draws on the canvas', () => {
    const painter = preparePainter({ type: 'fx', effect: 'sheen', target: 'layer:1', at: 1 } as Graphic, 0, env());

    expect(painter?.outline).toMatchObject({ x: 320, y: 144, w: 640, h: 432 });
    expect(painter?.span[0]).toBeCloseTo(0.65);
    expect(painter?.paint).toBeTypeOf('function');
  });

  it('does not outline a whole-frame effect, and draws picture effects as a surface', () => {
    const glass = preparePainter({ type: 'fx', effect: 'glass' } as Graphic, 0, env());

    expect(glass?.outline).toBeNull();
    expect(glass?.surface?.(1)).toMatchObject({ box: { x: 0, y: 0, w: 1280, h: 720 }, opacity: 1 });
  });

  it('leaves out what reduced motion drops, and keeps the reduced stand-in of the rest', () => {
    expect(preparePainter({ type: 'fx', effect: 'bokeh' } as Graphic, 0, env({ reduced: true }))?.absent).toBe(true);
    expect(
      preparePainter({ type: 'fx', effect: 'sheen' } as Graphic, 0, env({ reduced: true }))?.absent
    ).toBeUndefined();
  });

  it('previews strokes through the engine plans and nothing for the other graphics', () => {
    // A plain corners graphic has the engine's box too: the frame minus its 56 px inset.
    expect(preparePainter({ type: 'corners', at: 0.2 } as Graphic, 0, env())?.outline).toEqual({
      x: 56,
      y: 56,
      w: 1168,
      h: 608,
    });
    expect(preparePainter({ type: 'frame', target: 'layer:1', trace: 'path' } as Graphic, 0, env())?.outline).toEqual({
      x: 296,
      y: 120,
      w: 688,
      h: 480,
    });
    expect(preparePainter({ type: 'flash' } as Graphic, 0, env())).toBeNull();
    expect(preparePainter({ type: 'fx', effect: 'sheen', target: 'layer:9' } as Graphic, 0, env())).toBeNull();
  });
});

describe('sheen', () => {
  it('sweeps the band from fully before the target to fully past it', () => {
    const band = bandOf(context({ effect: 'sheen', target: 'layer:1', direction: 'right' }));

    expect(sheenAlong(band, 640, 0)).toBeCloseTo(-band.along / 2);
    expect(sheenAlong(band, 640, 1)).toBeCloseTo(640 + band.along / 2);
    expect(sheenAlong({ ...band, forward: false }, 640, 0)).toBeCloseTo(640 + band.along / 2);
  });
});

describe('ripple', () => {
  it('grows each ring from its start size while its alpha decays, rings staggered', () => {
    const fx = context<'ripple'>({ effect: 'ripple', target: 'layer:1', rings: 2, start: 0.4, duration: 1 });
    const plan = ripplePlan(fx);

    if (!plan) throw new Error('no plan');

    const [first, second] = passStarts(fx).flatMap((t0) => [0, 1].map((i) => ringWindow(fx, plan, t0, i)));
    const early = ringAt(fx, plan, first, first.start + 0.01);
    const late = ringAt(fx, plan, first, first.start + first.life * 0.8);

    expect(second.start).toBeGreaterThan(first.start);
    expect(early?.scale).toBeCloseTo(0.4, 1);
    expect(late?.scale).toBeGreaterThan(early?.scale ?? 1);
    expect(late?.alpha).toBeLessThan(fx.peak * 0.1);
    expect(ringAt(fx, plan, first, first.start - 0.1)).toBeNull();
  });

  it('places the rings at the authored origin of the target', () => {
    const fx = context<'ripple'>({ effect: 'ripple', target: 'layer:1', origin: { x: 0, y: 0 } });
    const plan = ripplePlan(fx);

    expect(fx.target.x + (plan?.cx ?? 0)).toBe(320);
    expect(fx.target.y + (plan?.cy ?? 0)).toBe(144);
  });
});

describe('glint and particles', () => {
  it('grows a star then shrinks it back to nothing', () => {
    const fx = context<'glint'>({ effect: 'glint', target: 'layer:1', count: 3 });
    const star = glintPlan(fx)?.stars[0];

    if (!star) throw new Error('no star');

    const peak = starScale(fx, star, star.start + star.life * 0.45);

    expect(peak).toBeGreaterThan(starScale(fx, star, star.start + star.life * 0.1));
    expect(starScale(fx, star, star.start + star.life)).toBeCloseTo(0);
  });

  it('drifts a bokeh disc along its heading', () => {
    const fx = context<'bokeh'>({ effect: 'bokeh', drift: 0, speed: 0.1, count: 4 });
    const disc = bokehField(fx).particles[0];
    const [x0] = particleAt(fx, disc, fx.at);
    const [x1] = particleAt(fx, disc, fx.at + 2);

    expect(x1 - x0).toBeCloseTo(disc.vx * 2, 0);
    expect(disc.vx).toBeGreaterThan(0);
  });
});

describe('strokes', () => {
  it('frames the frame minus the inset, or the target plus the clearance', () => {
    const plain = strokeRequest({ type: 'corners' } as StrokeGraphic, 0, env()) as OutlineRequest;
    const around = strokeRequest(
      { type: 'frame', target: 'layer:1', clearance: 10 } as StrokeGraphic,
      0,
      env()
    ) as OutlineRequest;

    expect(outlineBox(plain, env())).toEqual({ x: 56, y: 56, w: 1168, h: 608 });
    expect(outlineBox(around, env())).toEqual({ x: 310, y: 134, w: 660, h: 452 });
  });

  it('resolves theme colours the way the compile path does', () => {
    const request = strokeRequest(
      { type: 'frame', color: '$color.accent' } as StrokeGraphic,
      0,
      env({ theme: { extends: 'leclap', colors: { accent: '#FF0000' } } })
    );

    expect(request.ctx.masks?.color('$color.accent')).toBe('#FF0000');
    expect(request.section).toMatchObject({ type: 'color_background', options: { backgroundColor: '#101020' } });
  });

  it('finds the sample of a section time', () => {
    const samples = [
      { from: 0, to: 1, pose: { levels: [], grow: 0, alpha: 1 } },
      { from: 1, to: undefined, pose: { levels: [], grow: 0, alpha: 0.5 } },
    ];

    expect(sampleAt(samples, 0.5)).toBe(samples[0]);
    expect(sampleAt(samples, 9)).toBe(samples[1]);
    expect(sampleAt(samples, -1)).toBeNull();
  });

  it('fringes a chromatic hit with the offsets the render uses, then nothing once it settles', () => {
    const fx = context<'chromatic'>({ effect: 'chromatic', target: 'layer:1', at: 1, shift: 0.02, angle: 0 });
    const runs = chromaticRuns(fx);
    const painter = preparePainter(
      { type: 'fx', effect: 'chromatic', target: 'layer:1', at: 1, shift: 0.02, angle: 0 } as Graphic,
      0,
      env()
    );

    expect(painter?.paint).toBeTypeOf('function');
    expect(splitAt(runs, 1.01)).toEqual({ dx: runs[0].dx, dy: 0 });
    expect(runs[0].dx).toBe(9);
    expect(splitAt(runs, 3)).toBeNull();
    expect(preparePainter({ type: 'fx', effect: 'chromatic' } as Graphic, 0, env({ reduced: true }))?.absent).toBe(
      true
    );
  });

  it('strokes the red and blue fringes at the run offsets on a hit, and draws nothing between hits', () => {
    const fields = { effect: 'chromatic', target: 'layer:1', at: 1, shift: 0.02, angle: 0 };
    const fx = context<'chromatic'>(fields);
    const [run] = chromaticRuns(fx);
    const { x, y, w, h } = fx.target;
    const strokes: { style: unknown; rect: number[] }[] = [];
    const ctx = {
      strokeStyle: '',
      save: () => {},
      restore: () => {},
      setLineDash: () => {},
      strokeRect: (...rect: number[]) => strokes.push({ style: ctx.strokeStyle, rect }),
    } as unknown as CanvasRenderingContext2D;
    const painter = preparePainter({ type: 'fx', ...fields } as Graphic, 0, env());

    painter?.paint?.(ctx, run.from + 0.001);

    expect(strokes).toEqual([
      { style: '#ff2030', rect: [x - run.dx, y - run.dy, w, h] },
      { style: '#2050ff', rect: [x + run.dx, y + run.dy, w, h] },
    ]);

    strokes.length = 0;
    painter?.paint?.(ctx, 3);

    expect(strokes).toEqual([]);
  });

  it("grids a mosaic at the render's block size, then nothing once it resolves", () => {
    const fields = { effect: 'mosaic', target: 'layer:1', at: 1, block: 0.1, mode: 'resolve' };
    const runs = mosaicRuns(context<'mosaic'>(fields));
    const painter = preparePainter({ type: 'fx', ...fields } as Graphic, 0, env());

    expect(painter?.paint).toBeTypeOf('function');
    // 10 % of the 432 px short side of the card.
    expect(blockAt(runs, 1.01)).toBe(43);
    expect(blockAt(runs, 3)).toBeNull();
    expect(mosaicRuns(context<'mosaic'>(fields, env({ reduced: true })))).toEqual([]);
    expect(mosaicRuns(context<'mosaic'>({ ...fields, mode: 'hold' }, env({ reduced: true })))).toHaveLength(1);
  });
});

describe('fisheye', () => {
  it('bows a vertical grid line away from the lens axis at mid height, from the engine plan', () => {
    const fx = context<'fisheye'>({ effect: 'fisheye', strength: 0.8, curve: 0 });
    const grid = fisheyeGrid(fx);
    const left = grid[0];
    const top = left[0];
    const middle = left[Math.floor(left.length / 2)];

    expect(grid).toHaveLength(10);
    expect(middle[0]).toBeLessThan(top[0] - 6);
  });

  it('holds still under reduced motion and draws on the canvas', () => {
    const painter = preparePainter({ type: 'fx', effect: 'fisheye' } as Graphic, 0, env({ reduced: true }));

    expect(painter?.absent).toBeUndefined();
    expect(painter?.paint).toBeTypeOf('function');
  });

  describe('strobe', () => {
    const fields = { effect: 'strobe', mode: 'flash', rate: 12, at: 1, duration: 2, color: '#ffffff' };

    it('flashes with the pulses the render uses, computed once, and nothing between them', () => {
      const plan = strobePlan(context<'strobe'>(fields));
      const painter = preparePainter({ type: 'fx', ...fields } as Graphic, 0, env());

      expect(painter?.paint).toBeTypeOf('function');
      expect(plan.length).toBeGreaterThan(2);
      expect(pulseAt(plan, plan[0].from + 0.001)).toBe(plan[0]);
      expect(pulseAt(plan, plan[0].to + 0.001)).toBeNull();
      expect(pulseAt(plan, 5)).toBeNull();
      // The same graphic prepared twice draws the same pulses: no random draw happens per paint.
      expect(strobePlan(context<'strobe'>(fields))).toEqual(plan);
    });

    it('fills the target with the pulse colour at the pulse strength, and leaves rest frames alone', () => {
      const [pulse] = strobePlan(context<'strobe'>(fields));
      const fills: { style: unknown; alpha: number; rect: number[] }[] = [];
      const ctx = {
        fillStyle: '',
        globalAlpha: 1,
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        rect: () => {},
        roundRect: () => {},
        clip: () => {},
        fill: () => {},
        fillRect: (...rect: number[]) => fills.push({ style: ctx.fillStyle, alpha: ctx.globalAlpha, rect }),
      } as unknown as CanvasRenderingContext2D;
      const painter = preparePainter({ type: 'fx', ...fields } as Graphic, 0, env());

      painter?.paint?.(ctx, pulse.from + 0.001);

      expect(fills).toHaveLength(1);
      expect(fills[0].alpha).toBeCloseTo(pulse.amount, 5);
      expect(fills[0].alpha).toBeLessThanOrEqual(0.3);

      fills.length = 0;
      painter?.paint?.(ctx, pulse.to + 0.001);

      expect(fills).toEqual([]);
    });

    it('plans a known input pulse by pulse, independently of the planner', () => {
      // 12 a second is clamped to every 10 frames at 30 fps; a flash is 0.3 of that (3 frames) wide.
      const plan = strobePlan(context<'strobe'>(fields));

      expect(plan.map((pulse) => Math.round(pulse.from * 30))).toEqual([30, 40, 50, 60, 70, 80]);
      expect(plan.map((pulse) => Math.round((pulse.to - pulse.from) * 30))).toEqual([3, 3, 3, 3, 3, 3]);
      expect(plan.every((pulse) => pulse.color.toLowerCase() === '#ffffff' && pulse.amount <= 0.3)).toBe(true);
    });

    it('plays the one capped train of a section that stacks strobes', () => {
      const graphics = [
        { type: 'fx', ...fields, rate: 3, at: 0 },
        { type: 'fx', ...fields, rate: 3, at: 1 / 6 },
      ] as Graphic[];
      const starts = graphics.flatMap((g, i) => {
        const fx = previewFxContext(g, i, env()) as unknown as FxContext<'strobe'>;

        fx.siblings = [previewFxContext(graphics[1 - i], 1 - i, env())!];

        return strobePlan(fx).map((pulse) => Math.round(pulse.from * 30));
      });

      expect(starts.length).toBeGreaterThan(3);
      expect(Math.max(...starts.map((s) => starts.filter((o) => o >= s && o < s + 30).length))).toBeLessThanOrEqual(3);
    });

    it('veils an rgb pulse with the chroma share, as the render pushes the colour twice as far', () => {
      const rgb = { ...fields, mode: 'rgb', rate: 3 };
      const [pulse] = strobePlan(context<'strobe'>(rgb));
      const alphas: number[] = [];
      const ctx = {
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        roundRect: () => {},
        clip: () => {},
        fillRect: () => alphas.push(ctx.globalAlpha),
        globalAlpha: 1,
        fillStyle: '',
      } as unknown as CanvasRenderingContext2D;

      preparePainter({ type: 'fx', ...rgb } as Graphic, 0, env())?.paint?.(ctx, pulse.from + 0.001);

      expect(pulse.chroma).toBeCloseTo(2 * pulse.amount, 5);
      expect(alphas[0]).toBeCloseTo(pulse.chroma, 5);
    });

    it('is absent under reduced motion', () => {
      expect(preparePainter({ type: 'fx', ...fields } as Graphic, 0, env({ reduced: true }))?.absent).toBe(true);
    });
  });
});
