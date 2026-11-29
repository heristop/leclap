// The zoom-blur preview streaks from the engine's centre and strength, then settles to nothing.
import { describe, expect, it } from 'vitest';
import type { Graphic } from 'ffmpeg-video-composer/src/schemas/graphics.schemas.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import type { FxEffectName } from 'ffmpeg-video-composer/src/schemas/fx-primitives.schemas.ts';
import { zoomBlurLook } from 'ffmpeg-video-composer/src/editor/presets/fx-zoom-blur.ts';
import { newSection, type EditorSection } from '../../templateEditorModel';
import { previewFxContext, type PreviewEnv } from './fx-context';
import { streakAt } from './paint-zoom-blur';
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

function context<N extends FxEffectName = 'zoom-blur'>(fields: Record<string, unknown>, e = env()): FxContext<N> {
  return previewFxContext({ type: 'fx', ...fields } as Graphic, 0, e) as unknown as FxContext<N>;
}

describe('zoom-blur preview', () => {
  it('streaks a zoom blur from its centre by the strength the render uses, then nothing once it settles', () => {
    const fields = { effect: 'zoom-blur', target: 'layer:1', at: 1, strength: 0.2, center: { x: 0.25, y: 0.5 } };
    const fx = context(fields);
    const painter = preparePainter({ type: 'fx', ...fields } as Graphic, 0, env());

    expect(painter?.paint).toBeTypeOf('function');
    // The layer card is 640 x 432 at (320, 144): a centre a quarter across it.
    expect(streakAt(fx, 1.01)).toMatchObject({ x: 480, y: 360 });
    expect(streakAt(fx, 1.01)?.reach).toBeGreaterThan(0.15);
    expect(streakAt(fx, 1.2)?.reach).toBeLessThan(streakAt(fx, 1.05)?.reach as number);
    expect(streakAt(fx, 3)).toBeNull();
    expect(preparePainter({ type: 'fx', effect: 'zoom-blur' } as Graphic, 0, env({ reduced: true }))?.absent).toBe(
      true
    );
  });

  it('draws an untuned zoom blur the same on every paint, at the strength the engine draws from the seed', () => {
    const graphic = { type: 'fx', effect: 'zoom-blur', at: 1 } as Graphic;
    const alphas: number[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key) => (key in target ? target[key as string] : () => undefined),
      set: (target, key, value) => {
        if (key === 'globalAlpha') alphas.push(value as number);
        target[key as string] = value;

        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const painter = preparePainter(graphic, 0, env());

    painter?.paint?.(ctx, 1.01);
    painter?.paint?.(ctx, 1.01);
    painter?.paint?.(ctx, 1.01);

    // A fresh context with the same seed draws the strength once: the alpha is 3 x strength (hit 1, under the cap).
    const expected = 3 * zoomBlurLook(context({ effect: 'zoom-blur', at: 1 })).strength;

    expect(alphas).toHaveLength(3);
    expect(new Set(alphas).size).toBe(1);
    expect(alphas[0]).toBeCloseTo(expected, 8);
  });
});
