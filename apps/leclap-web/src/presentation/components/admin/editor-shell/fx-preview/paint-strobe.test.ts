// The strobe preview flashes the pulses the render plans, once per pass, under the capped rate, and nothing between them.
import { describe, expect, it } from 'vitest';
import type { Graphic } from 'ffmpeg-video-composer/src/schemas/graphics.schemas.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import { strobePlan } from 'ffmpeg-video-composer/src/editor/presets/fx-strobe.ts';
import { newSection, type EditorSection } from '../../templateEditorModel';
import { previewFxContext, type PreviewEnv } from './fx-context';
import { pulseAt } from './paint-strobe';
import { preparePainter } from './prepare';

const env = (overrides: Partial<PreviewEnv> = {}): PreviewEnv => ({
  orientation: 'landscape',
  section: {
    ...newSection('color'),
    color: '#101020',
    layers: [{ color: '#101020' }, { color: '#30306a', x: 320, y: 144, w: 640, h: 432 }],
  } as EditorSection,
  sectionIndex: 0,
  sectionSeconds: 6,
  reduced: false,
  ...overrides,
});

function context(fields: Record<string, unknown>): FxContext<'strobe'> {
  return previewFxContext({ type: 'fx', ...fields } as Graphic, 0, env()) as unknown as FxContext<'strobe'>;
}

describe('strobe preview', () => {
  const fields = { effect: 'strobe', mode: 'flash', rate: 12, at: 1, duration: 2, color: '#ffffff' };

  it('flashes with the pulses the render uses, computed once, and nothing between them', () => {
    const plan = strobePlan(context(fields));
    const painter = preparePainter({ type: 'fx', ...fields } as Graphic, 0, env());

    expect(painter?.paint).toBeTypeOf('function');
    expect(plan.length).toBeGreaterThan(2);
    expect(pulseAt(plan, plan[0].from + 0.001)).toBe(plan[0]);
    expect(pulseAt(plan, plan[0].to + 0.001)).toBeNull();
    expect(pulseAt(plan, 5)).toBeNull();
    // The same graphic prepared twice draws the same pulses: no random draw happens per paint.
    expect(strobePlan(context(fields))).toEqual(plan);
  });

  it('fills the target with the pulse colour at the pulse strength, and leaves rest frames alone', () => {
    const [pulse] = strobePlan(context(fields));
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
    const plan = strobePlan(context(fields));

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
    const [pulse] = strobePlan(context(rgb));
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
