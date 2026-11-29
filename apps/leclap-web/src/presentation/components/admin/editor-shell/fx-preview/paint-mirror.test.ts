// The mirror preview shades where the reflection lands, from the engine's plan, and only inside a pass.
import { describe, expect, it } from 'vitest';
import type { Graphic } from 'ffmpeg-video-composer/src/schemas/graphics.schemas.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import { mirrorPlan } from 'ffmpeg-video-composer/src/editor/presets/fx-mirror.ts';
import { newSection, type EditorSection } from '../../templateEditorModel';
import { previewFxContext, type PreviewEnv } from './fx-context';
import { reflectedBoxes } from './paint-mirror';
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

function context(fields: Record<string, unknown>): FxContext<'mirror'> {
  return previewFxContext({ type: 'fx', ...fields } as Graphic, 0, env()) as unknown as FxContext<'mirror'>;
}

describe('mirror preview', () => {
  it('shades where the mirror lands, from the engine plan, and keeps it under reduced motion', () => {
    const graphic = { type: 'fx', effect: 'mirror', target: 'layer:1', at: 1, mode: 'quad' } as Graphic;
    const fx = context({ effect: 'mirror', target: 'layer:1', at: 1, mode: 'quad' });
    const painter = preparePainter(graphic, 0, env());

    expect(painter?.paint).toBeTypeOf('function');
    // layer:1 is 640×432 at (320, 144): the right half, then the bottom half.
    const boxes = reflectedBoxes(fx.target, mirrorPlan(fx));

    expect(boxes).toEqual([
      { x: 640, y: 144, w: 320, h: 432 },
      { x: 320, y: 360, w: 640, h: 216 },
    ]);
    expect(filledBoxes(painter, 1.5)).toEqual(boxes);

    const reduced = preparePainter(graphic, 0, env({ reduced: true }));

    expect(reduced).toBeDefined();
    expect(reduced?.absent).not.toBe(true);
    expect(filledBoxes(reduced, 1.5)).toEqual(boxes);
  });

  it('draws the mirror only inside a pass when it repeats', () => {
    const graphic = {
      type: 'fx',
      effect: 'mirror',
      target: 'layer:1',
      at: 1,
      duration: 0.5,
      repeat: 3,
      every: 1,
    } as Graphic;
    const painter = preparePainter(graphic, 0, env());

    expect(filledBoxes(painter, 1.2)).toHaveLength(1);
    expect(filledBoxes(painter, 1.7)).toHaveLength(0);
    expect(filledBoxes(painter, 2.2)).toHaveLength(1);
    expect(filledBoxes(painter, 3.2)).toHaveLength(1);
    expect(filledBoxes(painter, 3.7)).toHaveLength(0);
  });
});

/** The areas a painter fills at section time `t`, recorded from a stub canvas context. */
function filledBoxes(painter: ReturnType<typeof preparePainter>, t: number): unknown[] {
  const boxes: unknown[] = [];
  const noop = () => {};
  const ctx = new Proxy(
    { fillRect: (x: number, y: number, w: number, h: number) => boxes.push({ x, y, w, h }) },
    { get: (target, key) => (key in target ? target[key as 'fillRect'] : noop), set: () => true }
  ) as unknown as CanvasRenderingContext2D;

  painter?.paint?.(ctx, t);

  return boxes;
}
