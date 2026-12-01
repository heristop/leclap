import { describe, expect, it } from 'vitest';
import { spriteStream } from '@/editor/presets/fx-marks';
import type { AnyFxContext } from '@/editor/presets/fx-kit';

const fx = {
  frame: { width: 1080, height: 1350, fps: 30 },
  at: 1.6,
  end: 2.466667,
  prefix: 'fx4_',
  sprite: () => 'input:fx4_ring',
} as unknown as AnyFxContext;

describe('spriteStream window', () => {
  it('cuts the window from the start of the held sprite and moves it to section time', () => {
    const stream = spriteStream(fx, 'ring', { kind: 'ring', w: 100, h: 100 }, 1);
    const filters = stream?.chains[0].filters.map((f) => `${f.type}=${f.value}`);

    expect(filters).toEqual(['format=rgba', 'fps=30', 'trim=start=0:end=0.866667', 'setpts=PTS-STARTPTS+1.6/TB']);
  });
});
