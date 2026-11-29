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

  // The deepest parenthesis nesting of an expression: FFmpeg's parser has a fixed limit on it.
  function depth(expression: string): number {
    let current = 0;
    let max = 0;

    for (const char of expression) {
      if (char === '(') max = Math.max(max, ++current);
      if (char === ')') current--;
    }

    return max;
  }

  it('keeps every expression shallow enough for FFmpeg to parse', () => {
    const cases = [
      ...[undefined, 'spring(300, 26, 1, 0)', 'ease-out-back', 'spring(120, 8, 1, 0)'].map((ease) => ({
        ease,
        duration: BOUNDARY.duration,
        fps: BOUNDARY.fps,
      })),
      { ease: undefined, duration: 1.5, fps: 60 },
      { ease: 'spring(300, 26, 1, 0)', duration: 1.5, fps: 60 },
    ];

    for (const { ease, duration, fps } of cases) {
      const graph = designedTransitionGraph({ ...BOUNDARY, type: 'spin', ease, duration, fps });
      const expressions = [...graph.matchAll(/(?:a|w|h)='([^']*)'/g)].map((m) => m[1]);

      expect(expressions.length).toBeGreaterThan(0);
      for (const expression of expressions) {
        expect(depth(expression), `${ease} ${duration}s @${fps}: ${expression.slice(0, 40)}`).toBeLessThanOrEqual(40);
      }
    }
  });

  it('keeps the zoom table finite when the ease sits on 0 or 1 at the cut', () => {
    for (const type of TYPES) {
      for (const ease of ['steps(1)', 'steps(1, start)']) {
        const graph = designedTransitionGraph({ ...BOUNDARY, type, ease });

        expect(graph, `${type} ${ease}`).not.toMatch(/NaN|Infinity/);
      }
    }
  });

  it('survives a duration under one frame, or of exactly one: a plain cut, one frame, no recursion', () => {
    for (const [duration, fps] of [
      [0.02, 30],
      [0.04, 25],
      [0.01, 60],
    ]) {
      for (const type of TYPES) {
        const graph = designedTransitionGraph({ ...BOUNDARY, type, duration, fps });

        expect(graph, `${type} ${duration}s @${fps}`).toContain('[dt0mix]');
        expect(graph).not.toMatch(/NaN|Infinity/);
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
    ease?: string,
    timing: { duration?: number; fps?: number } = {}
  ): Buffer[] {
    const { duration = DURATION, fps = FPS } = timing;
    const boundary = { ...BOUNDARY, offset: OFFSET, duration, width: W, height: H, fps, type, ease };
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

  const flat = ([W, H]: [number, number], color: string, fps = FPS) => `color=c=${color}:s=${W}x${H}:r=${fps}:d=2`;

  it.each([[[2880, 720] as [number, number]], [[720, 2880] as [number, number]]])(
    'crossfades %j on real frames: the right frame count, the first scene to the second',
    (size) => {
      const frames = render(size, [flat(size, 'red'), flat(size, 'blue')], 'spin');
      const mid = (frame: Buffer) => [frame[0], frame[2]];

      const turned = render([1280, 720], [flat([1280, 720], 'red'), flat([1280, 720], 'blue')], 'spin');

      expect(frames).toHaveLength(turned.length);
      expect(mid(frames[0])[0]).toBeGreaterThan(200);
      expect(mid(frames.at(-1) as Buffer)[1]).toBeGreaterThan(200);
    }
  );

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

  it('starts on the outgoing scene and lands on the incoming one, upright and unzoomed', () => {
    const size: [number, number] = [320, 180];
    const [W, H] = size;
    // Both scenes are two-tone: the angle and the zoom show on the incoming one too.
    const frames = render(size, [half(size), half(size)], 'spin');
    const row = H / 2;
    // Where, along a row, the bright left half gives way to the dark one.
    const edge = (frame: Buffer, y: number) => {
      for (let x = 0; x < W; x++) if (px(frame, W, x, y) < 0x90) return x;

      return W;
    };

    // The scene's bright left half and dark right half, in place on the first frame of the mix.
    expect(px(frames[MIX], W, W / 4, row)).toBeGreaterThan(0xe0);
    expect(px(frames[MIX], W, (3 * W) / 4, row)).toBeLessThan(0x40);
    expect(Math.abs(edge(frames[MIX], row) - W / 2)).toBeLessThanOrEqual(4);

    // The last frame of the mix is the incoming scene, upright and unzoomed: the edge is back at W/2 on every row
    // (a tilt moves it with the row), and the halves keep their size.
    const last = frames[MIX + FRAMES - 1];

    for (const y of [Math.round(H * 0.2), row, Math.round(H * 0.8)]) {
      expect(Math.abs(edge(last, y) - W / 2), `row ${y}`).toBeLessThanOrEqual(4);
    }
    expect(px(last, W, W / 4, row)).toBeGreaterThan(0xe0);
    expect(px(last, W, (3 * W) / 4, row)).toBeLessThan(0x40);

    // After the mix the frame is the incoming scene itself, through the same conversion.
    const incoming = plain(size, half(size));

    expect(Math.abs(px(frames.at(-1) as Buffer, W, W / 4, row) - px(incoming, W, W / 4, row))).toBeLessThanOrEqual(1);
  });

  it('never shows a corner with an ease that sits on 0 or 1 at the cut (a one-step staircase)', () => {
    const size: [number, number] = [320, 180];
    const [W, H] = size;

    for (const type of TYPES) {
      for (const ease of ['steps(1)', 'steps(1, start)']) {
        const frames = render(size, [flat(size, '0xB0B0B0'), flat(size, '0x90D0FF')], type, ease);

        expect(frames.length, `${type} ${ease}`).toBe(Math.round((OFFSET + 2) * FPS));
        for (const frame of frames.slice(MIX, MIX + FRAMES)) {
          const corners = [0, W - 1].flatMap((x) =>
            [0, H - 1].map((y) => Math.min(...frame.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)))
          );

          expect(Math.min(...corners), `${type} ${ease}`).toBeGreaterThan(100);
        }
      }
    }
  });

  it('renders a transition under one frame as a plain cut, the timeline intact', () => {
    const size: [number, number] = [320, 180];

    // The frame counts xfade itself gives (checked against `xfade=duration=…:offset=0.3`).
    for (const [duration, fps, expected] of [
      [0.02, 30, 69],
      [0.04, 25, 58],
    ]) {
      for (const type of TYPES) {
        const frames = render(size, [flat(size, '0xB0B0B0', fps), flat(size, '0x90D0FF', fps)], type, undefined, {
          duration,
          fps,
        });

        expect(frames.length, `${type} ${duration}s @${fps}`).toBe(expected);
      }
    }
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

describe('spin at extreme ratios', () => {
  // The turn needs a zoom of up to sqrt(1 + k²) (k the long side over the short one): at 4:1 that is about 4.1,
  // so the zoomed frame outgrows what FFmpeg scales safely, and the transition crossfades instead.
  const zoomedSide = (graph: string) =>
    Math.max(0, ...[...graph.matchAll(/scale=w='trunc\((\d+)\*\(/g)].map((m) => Number(m[1])));

  it.each([
    ['4:1', 2880, 720],
    ['1:4', 720, 2880],
    ['4:1 at 1080p', 4320, 1080],
  ])('crossfades %s instead of zooming past the image-size limit', (_name, width, height) => {
    const graph = designedTransitionGraph({ ...BOUNDARY, width, height, type: 'spin' });

    expect(graph).not.toContain('rotate=');
    expect(graph).toContain('blend=all_expr=');
    expect(graph).toContain('[dt0mix]');
  });

  it('keeps the turn wherever the zoomed frame stays inside the limit', () => {
    for (const [width, height] of [
      [1280, 720],
      [720, 1280],
      [1680, 720],
      [2160, 720],
      [2520, 1080],
    ]) {
      const graph = designedTransitionGraph({ ...BOUNDARY, width, height, type: 'spin' });

      expect(graph, `${width}x${height}`).toContain('rotate=');
      expect(zoomedSide(graph)).toBeGreaterThan(0);
    }
  });
});
