// The flare preview draws the engine's plan: the source drifts one way and its ghosts the other, between passes it
// draws nothing, and under reduced motion it keeps one faint core.
import { describe, expect, it } from 'vitest';
import type { Graphic } from 'ffmpeg-video-composer/src/schemas/graphics.schemas.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import { flarePlan, pulseAt } from 'ffmpeg-video-composer/src/editor/presets/fx-flare.ts';
import { newSection, type EditorSection } from '../../templateEditorModel';
import { previewFxContext, type PreviewEnv } from './fx-context';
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

function context(fields: Record<string, unknown>): FxContext<'flare'> {
  return previewFxContext({ type: 'fx', ...fields } as Graphic, 0, env()) as unknown as FxContext<'flare'>;
}

describe('flare preview', () => {
  interface Fill {
    at: [number, number];
    size: [number, number];
  }

  // A canvas stub recording where each piece is drawn (translate + scale) and counting gradients.
  function recorder() {
    const fills: Fill[] = [];
    let at: [number, number] = [0, 0];
    let size: [number, number] = [1, 1];
    const ctx = {
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      roundRect: () => {},
      rect: () => {},
      clip: () => {},
      rotate: () => {},
      translate: (x: number, y: number) => {
        at = [x, y];
      },
      scale: (x: number, y: number) => {
        size = [x, y];
      },
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => fills.push({ at, size }),
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D;

    return { ctx, fills };
  }

  const fields = { effect: 'flare', at: 1, duration: 1, ease: 'linear', ghosts: 4, drift: { x: 0.2, y: 0 } };

  it('draws the engine plan, drifting the source one way and its ghosts the other', () => {
    const fx = context(fields);
    const plan = flarePlan(fx);
    const painter = preparePainter({ type: 'fx', ...fields } as Graphic, 0, env());
    const early = recorder();
    const late = recorder();

    painter?.paint?.(early.ctx, 1.25);
    painter?.paint?.(late.ctx, 1.5);

    expect(early.fills).toHaveLength(plan.length);
    expect(late.fills).toHaveLength(plan.length);

    const core = plan.length - 1;
    const mirror = plan.findIndex((piece) => piece.kind === 'ghost' && piece.dx < 0);

    expect(late.fills[core].at[0]).toBeGreaterThan(early.fills[core].at[0]);
    expect(late.fills[mirror].at[0]).toBeLessThan(early.fills[mirror].at[0]);
    expect(early.fills[core].at[0]).toBeCloseTo(fx.target.x + plan[core].cx + plan[core].dx * 0.25, 5);
  });

  it('draws nothing between passes or outside the window, and fades with the engine envelope', () => {
    const repeating = { ...fields, repeat: 2, every: 2 };
    const fx = context(repeating);
    const painter = preparePainter({ type: 'fx', ...repeating } as Graphic, 0, env());
    const rest = recorder();

    painter?.paint?.(rest.ctx, 2.5);
    // the second pass (starts at 3 s) draws again at the same progress as the first
    const again = recorder();
    const first = recorder();

    painter?.paint?.(again.ctx, 3.25);
    painter?.paint?.(first.ctx, 1.25);

    expect(pulseAt(fx, 0.25)).toBeGreaterThan(0);
    expect(pulseAt(fx, 1.2)).toBe(0);
    expect(rest.fills).toHaveLength(0);
    expect(again.fills[0].at[0]).toBeCloseTo(first.fills[0].at[0], 5);
  });

  it('computes the look once: painting twice moves nothing and draws no random number', () => {
    const painter = preparePainter({ type: 'fx', effect: 'flare', at: 1 } as Graphic, 0, env());
    const a = recorder();
    const b = recorder();

    painter?.paint?.(a.ctx, 1.4);
    painter?.paint?.(b.ctx, 1.4);

    expect(b.fills).toEqual(a.fills);
  });

  it('shows one still faint core under reduced motion', () => {
    const painter = preparePainter({ type: 'fx', effect: 'flare', at: 1 } as Graphic, 0, env({ reduced: true }));
    const reduced = recorder();

    painter?.paint?.(reduced.ctx, 1.6);

    expect(painter?.absent).toBeUndefined();
    expect(reduced.fills).toHaveLength(1);
  });
});
