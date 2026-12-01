// The echo preview draws the ghosts from the engine's own tmix weights, inside passes only, the same on every paint.
import { describe, expect, it } from 'vitest';
import type { Graphic } from 'ffmpeg-video-composer/src/schemas/graphics.schemas.ts';
import { echoLook } from 'ffmpeg-video-composer/src/editor/presets/fx-echo.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import { newSection, type EditorSection } from '../../templateEditorModel';
import { previewFxContext, type PreviewEnv } from './fx-context';
import { echoGhosts } from './paint-echo';
import { preparePainter } from './prepare';

const env = (overrides: Partial<PreviewEnv> = {}): PreviewEnv => ({
  orientation: 'landscape',
  section: { ...newSection('color'), color: '#101020', layers: [{ color: '#101020' }] } as EditorSection,
  sectionIndex: 0,
  sectionSeconds: 6,
  reduced: false,
  ...overrides,
});

function strokes(graphic: Graphic, times: number[]): { alphas: number[]; boxes: number[][] } {
  const alphas: number[] = [];
  const boxes: number[][] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key) => {
      if (key === 'strokeRect') return (...box: number[]) => boxes.push(box);

      return key in target ? target[key as string] : () => undefined;
    },
    set: (target, key, value) => {
      if (key === 'globalAlpha') alphas.push(value as number);
      target[key as string] = value;

      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  const painter = preparePainter(graphic, 0, env());

  for (const t of times) painter?.paint?.(ctx, t);

  return { alphas, boxes };
}

describe('echo preview', () => {
  it('draws one ghost per weighted older frame, brightest nearest, from the engine weights', () => {
    const fx = previewFxContext({ type: 'fx', effect: 'echo', frames: 4, decay: 0.5 } as Graphic, 0, env());
    const ghosts = echoGhosts(echoLook(fx as unknown as FxContext<'echo'>));

    expect(ghosts.map((ghost) => ghost.lag)).toEqual([1, 2, 3]);
    expect(ghosts[0].alpha).toBeGreaterThan(ghosts[1].alpha);
    expect(ghosts[1].alpha).toBeGreaterThan(ghosts[2].alpha);
    // A ghost-mode trail reaches every other frame: lags 2 and 4 only.
    const spaced = previewFxContext({ type: 'fx', effect: 'echo', frames: 3, mode: 'ghost' } as Graphic, 0, env());

    expect(echoGhosts(echoLook(spaced as unknown as FxContext<'echo'>)).map((ghost) => ghost.lag)).toEqual([2, 4]);
  });

  it('paints inside a pass only and identically on every paint', () => {
    const graphic = { type: 'fx', effect: 'echo', at: 1, duration: 0.5, frames: 3 } as Graphic;
    const { alphas, boxes } = strokes(graphic, [0.5, 1.1, 1.1, 2]);

    // Two ghosts per paint inside the pass, none outside.
    expect(alphas).toHaveLength(4);
    expect(boxes).toHaveLength(4);
    expect(boxes.slice(0, 2)).toEqual(boxes.slice(2));
  });

  it('is absent under reduced motion', () => {
    expect(preparePainter({ type: 'fx', effect: 'echo' } as Graphic, 0, env({ reduced: true }))?.absent).toBe(true);
  });
});
