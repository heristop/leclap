import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { designedTransitionGraph, isDesignedTransition } from '@/core/motion/transitions';
import { boundaryTransitions } from '@/director/prepare-build';
import {
  buildNormalizeGraph,
  buildVideoGraph,
  computeOffsets,
  effectiveDurations,
} from '@/editor/utils/transition-graph';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { TransitionSchema } from '@/schemas/effects.schemas';
import type { Section } from '@/core/types';

// The spin and spin-ccw designed transitions: the outgoing scene turns and zooms in, the incoming one keeps
// turning and settles upright. A rotated frame must never show the background behind its corners.

const BOUNDARY = {
  left: 'vs0',
  right: 'vs1',
  out: 'v0',
  id: 'dt0',
  offset: 2,
  duration: 0.6,
  width: 1280,
  height: 720,
  fps: 30,
};
const TYPES = ['spin', 'spin-ccw'] as const;

function filtersOf(graph: string): Set<string> {
  return new Set([...graph.matchAll(/(?:^|[\];,])([a-z]+)(?=[=[,;]|$)/g)].map((m) => m[1]));
}

function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-version'], { stdio: 'pipe' });

    return true;
  } catch {
    return false;
  }
}

describe('spin: schema and boundary', () => {
  it('registers both names as designed transitions the schema accepts', () => {
    for (const type of TYPES) {
      expect(isDesignedTransition(type), type).toBe(true);
      expect(TransitionSchema.safeParse({ type, duration: 0.6 }).success, type).toBe(true);
      expect(TransitionSchema.safeParse({ type, ease: 'spring(300, 26, 1, 0)' }).success, type).toBe(true);
    }
  });

  it('reaches the boundary with its name and ease', () => {
    const sections = [{ name: 'a' }, { name: 'b' }] as Section[];

    expect(boundaryTransitions(sections, { type: 'spin-ccw', duration: 0.6, ease: 'ease-out' })[0]).toMatchObject({
      type: 'spin-ccw',
      ease: 'ease-out',
    });
  });
});

describe('spin: graph shape', () => {
  it('turns each half on supersampled rotates, zooms with scale then overlay, and is no xfade', () => {
    const graph = designedTransitionGraph({ ...BOUNDARY, type: 'spin' });

    expect(graph.match(/rotate=/g)).toHaveLength(8);
    expect(graph.match(/blend=all_mode=average/g)).toHaveLength(6);
    expect(graph).toContain('eval=frame');
    expect(graph.match(/overlay=/g)).toHaveLength(2);
    expect(graph).not.toContain('xfade');
    expect(graph).toContain('[dt0mix]');
    expect(graph).toBe(designedTransitionGraph({ ...BOUNDARY, type: 'spin' }));
  });

  it('spin turns clockwise (positive angles), spin-ccw the other way', () => {
    const cw = designedTransitionGraph({ ...BOUNDARY, type: 'spin' });
    const ccw = designedTransitionGraph({ ...BOUNDARY, type: 'spin-ccw' });

    expect(cw).not.toMatch(/rotate=a='-/);
    expect(ccw.match(/rotate=a='-/g)).toHaveLength(8);
  });

  it('cuts the outgoing scene at the midpoint and starts the incoming one there', () => {
    const graph = designedTransitionGraph({ ...BOUNDARY, type: 'spin' });

    expect(graph).toContain('trim=end_frame=9');
    expect(graph).toContain('trim=start_frame=9');
  });

  it('keeps every expression shallow enough for FFmpeg to parse', () => {
    for (const ease of [undefined, 'spring(300, 26, 1, 0)', 'ease-out-back', 'spring(120, 8, 1, 0)']) {
      const graph = designedTransitionGraph({ ...BOUNDARY, type: 'spin', ease });
      const expressions = [...graph.matchAll(/(?:a|w|h)='([^']*)'/g)].map((m) => m[1]);

      expect(expressions.length).toBeGreaterThan(0);
      for (const expression of expressions) {
        expect(expression.match(/if\(lt\(/g)?.length ?? 0, `${ease}: ${expression.slice(0, 40)}`).toBeLessThanOrEqual(
          64
        );
      }
    }
  });

  it('lowers to on-device filters only, on the default curve and a spring', () => {
    for (const type of TYPES) {
      for (const ease of [undefined, 'spring(300, 26, 1, 0)']) {
        const graph = designedTransitionGraph({ ...BOUNDARY, type, ease });

        for (const filter of filtersOf(graph)) expect(DEVICE_FILTERS.has(filter), `${type}: ${filter}`).toBe(true);
        expect(graph).not.toMatch(/geq|displace|boxblur|hstack|\b(?:sin|cos)\(/);
      }
    }
  });
});

describe.skipIf(!hasFfmpeg())('spin: on real frames', () => {
  const FPS = 30;
  const OFFSET = 0.3;
  const DURATION = 0.6;
  const MIX = Math.round(OFFSET * FPS);
  const FRAMES = Math.round(DURATION * FPS);

  function render(
    [W, H]: [number, number],
    source: [string, string],
    type: (typeof TYPES)[number],
    ease?: string
  ): Buffer[] {
    const boundary = { ...BOUNDARY, offset: OFFSET, duration: DURATION, width: W, height: H, fps: FPS, type, ease };
    const graph =
      `${source[0]},format=yuv420p,settb=AVTB[vs0];${source[1]},format=yuv420p,settb=AVTB[vs1];` +
      designedTransitionGraph(boundary);
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-filter_complex', graph, '-map', '[v0]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
      { maxBuffer: 1 << 29 }
    );
    const size = W * H * 3;

    return Array.from({ length: raw.length / size }, (_, i) => raw.subarray(i * size, (i + 1) * size));
  }

  const flat = ([W, H]: [number, number], color: string) => `color=c=${color}:s=${W}x${H}:r=${FPS}:d=2`;

  // A scene's first frame after the same yuv420p → rgb24 round trip as `render`: the exact pixels a frame that shows
  // that scene untouched has, whatever this FFmpeg's colour conversion rounds to.
  function plain([W, H]: [number, number], source: string): Buffer {
    const raw = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-filter_complex',
      `${source},format=yuv420p[v]`,
      '-map',
      '[v]',
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ]);

    return raw.subarray(0, W * H * 3);
  }
  const half = ([W, H]: [number, number]) =>
    `color=c=0xF0F0F0:s=${W / 2}x${H}:r=${FPS}:d=2[l];color=c=0x303030:s=${W / 2}x${H}:r=${FPS}:d=2[r];[l][r]hstack`;
  const px = (frame: Buffer, W: number, x: number, y: number) => frame[(y * W + x) * 3];

  it('keeps the timeline: as many frames as xfade would', () => {
    const size: [number, number] = [320, 180];

    expect(render(size, [flat(size, '0xB0B0B0'), flat(size, '0x80C0FF')], 'spin').length).toBe(
      Math.round((OFFSET + DURATION + (2 - DURATION)) * FPS)
    );
  });

  // A flat scene brighter than the black a rotate fills with: any corner of black is the background.
  for (const size of [
    [320, 180],
    [180, 320],
  ] as Array<[number, number]>) {
    for (const type of TYPES) {
      for (const ease of [undefined, 'spring(300, 26, 1, 0)']) {
        it(`never shows the background in a corner: ${type} ${size.join('x')} ${ease ?? 'default'}`, () => {
          const [W, H] = size;
          const frames = render(size, [flat(size, '0xB0B0B0'), flat(size, '0x90D0FF')], type, ease);
          const border = (frame: Buffer) => {
            const lowest = (x: number, y: number) => Math.min(...frame.subarray((y * W + x) * 3, (y * W + x) * 3 + 3));
            let min = 255;

            for (let x = 0; x < W; x++) {
              min = Math.min(min, lowest(x, 0), lowest(x, 1), lowest(x, H - 2), lowest(x, H - 1));
            }
            for (let y = 0; y < H; y++) {
              min = Math.min(min, lowest(0, y), lowest(1, y), lowest(W - 2, y), lowest(W - 1, y));
            }

            return min;
          };

          for (let i = MIX; i < MIX + FRAMES; i++) {
            expect(border(frames[i]), `${type} frame ${i - MIX}: darkest pixel on the border`).toBeGreaterThan(100);
          }
        });
      }
    }
  }

  it('starts on the outgoing scene and lands on the incoming one', () => {
    const size: [number, number] = [320, 180];
    const [W, H] = size;
    const frames = render(size, [half(size), flat(size, '0x40A0E0')], 'spin');
    const incoming = plain(size, flat(size, '0x40A0E0'));
    const at = (frame: Buffer, x: number, y: number) => frame[(y * W + x) * 3];

    // The scene's bright left half and dark right half, in place on the first frame of the mix.
    expect(at(frames[MIX], W / 4, H / 2)).toBeGreaterThan(0xe0);
    expect(at(frames[MIX], (3 * W) / 4, H / 2)).toBeLessThan(0x40);
    // The last frame of the mix is already (all but) the incoming scene.
    expect(at(frames[MIX + FRAMES - 1], W / 2, H / 2)).toBeCloseTo(0x40, -1);
    // After the mix, the frame is the incoming scene itself: compared with that scene through the same conversion,
    // not with its nominal colour (FFmpeg builds round 0x40 to 0x40–0x42).
    expect(Math.abs((frames.at(-1)?.[0] ?? 0) - incoming[0])).toBeLessThanOrEqual(1);
  });

  it('turns clockwise for spin and counter-clockwise for spin-ccw', () => {
    const size: [number, number] = [320, 180];
    const [W, H] = size;
    const split: [string, string] = [half(size), half(size)];
    // Where, along one row, the bright left half gives way to the dark one.
    const edge = (frame: Buffer, y: number) => {
      for (let x = 0; x < W; x++) if (px(frame, W, x, y) < 0x90) return x;

      return W;
    };
    const early = MIX + 3;
    const cw = render(size, split, 'spin')[early];
    const ccw = render(size, split, 'spin-ccw')[early];
    const [top, bottom] = [Math.round(H * 0.2), Math.round(H * 0.8)];

    // Clockwise: the top of the vertical edge swings right, its bottom left.
    expect(edge(cw, top)).toBeGreaterThan(edge(cw, bottom));
    expect(edge(ccw, top)).toBeLessThan(edge(ccw, bottom));
  });

  it('zooms in on the outgoing scene as it turns', () => {
    const size: [number, number] = [320, 180];
    const [W, H] = size;
    const frames = render(size, [`testsrc2=s=${W}x${H}:r=${FPS}:d=2`, `testsrc2=s=${W}x${H}:r=${FPS}:d=2`], 'spin');

    expect(frames[MIX + 8].equals(frames[MIX])).toBe(false);
    expect(frames[MIX + 8].length).toBe(W * H * 3);
  });

  it('keeps the timeline of short sections: three 0.4 s sections, two boundaries, no collapse', () => {
    const [W, H] = [320, 180];

    for (const type of TYPES) {
      const transitions = [
        { type, duration: 0.3 },
        { type, duration: 0.3 },
      ];
      const probes = [0.4, 0.4, 0.4].map((duration) => ({ duration, hasAudio: false }));
      const effective = effectiveDurations(transitions, probes);
      const offsets = computeOffsets(probes, effective);
      const scale = `${W}:${H}`;
      const inputs = [0, 1, 2].flatMap(() => ['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=${FPS}:d=0.4`]);
      const graph =
        `${buildNormalizeGraph(3, scale, true)};` +
        buildVideoGraph(transitions, offsets, effective, '[vout]', { scale, fps: FPS });
      const raw = execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          ...inputs,
          '-filter_complex',
          graph,
          '-map',
          '[vout]',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          '-',
        ],
        { maxBuffer: 1 << 29 }
      );

      expect(effective, type).toEqual([0.2, 0.2]);
      expect(raw.length / (W * H * 3), type).toBe(Math.round((1.2 - 0.4) * FPS));
    }
  });
});
