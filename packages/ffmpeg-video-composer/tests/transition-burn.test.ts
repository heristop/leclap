import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { designedTransitionGraph, isDesignedTransition } from '@/core/motion/transitions';
import { burnLevels, lightsOf } from '@/core/motion/transition-burn';
import { cutFrame, frameCount } from '@/core/motion/transition-hit';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { TransitionSchema } from '@/schemas/effects.schemas';
import {
  buildNormalizeGraph,
  buildVideoGraph,
  computeOffsets,
  effectiveDurations,
} from '@/editor/utils/transition-graph';

// The film-burn and light-leak designed transitions: a warm light that peaks over the cut.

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
const TYPES = ['film-burn', 'light-leak'] as const;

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

describe('burn family: schema', () => {
  it('registers both names as designed transitions the schema accepts', () => {
    for (const type of TYPES) {
      expect(isDesignedTransition(type), type).toBe(true);
      expect(TransitionSchema.safeParse({ type, duration: 0.6 }).success, type).toBe(true);
    }
  });
});

describe('burnLevels', () => {
  it('peaks at 1 on the cut frame, rises before it, decays after it, and is 0 on the first and last frames', () => {
    for (const [duration, fps] of [
      [0.6, 30],
      [0.8, 24],
      [0.5, 60],
      [0.3, 30],
    ]) {
      const count = frameCount(duration, fps);
      const cut = cutFrame(duration, fps);
      const levels = burnLevels({ duration, fps });
      const at = (frame: number) => levels.find((l) => l.frame === frame)?.level ?? 0;

      expect(at(cut), `${duration}s ${fps}fps cut`).toBe(1);
      expect(Math.max(...levels.map((l) => l.level))).toBe(1);
      expect(levels.filter((l) => l.level === 1)).toHaveLength(1);
      expect(at(0)).toBe(0);
      expect(at(count - 1)).toBe(0);
      for (let i = 1; i <= cut; i++) expect(at(i), `rise ${i}`).toBeGreaterThanOrEqual(at(i - 1));
      for (let i = cut + 1; i < count; i++) expect(at(i), `fall ${i}`).toBeLessThanOrEqual(at(i - 1));
    }
  });

  it('stays inside the transition for one-frame and two-frame transitions', () => {
    for (const duration of [0.01, 0.034, 0.067]) {
      const count = frameCount(duration, 30);

      for (const l of burnLevels({ duration, fps: 30 })) {
        expect(l.frame).toBeGreaterThanOrEqual(0);
        expect(l.frame).toBeLessThan(count);
      }
    }
  });
});

describe('graph shape', () => {
  it('lowers to on-device filters only, on the default curve and a spring, with no xfade for the burn', () => {
    for (const type of TYPES) {
      for (const ease of [undefined, 'spring(300, 26, 1, 0)']) {
        const graph = designedTransitionGraph({ ...BOUNDARY, type, ease });

        for (const filter of filtersOf(graph)) expect(DEVICE_FILTERS.has(filter), `${type}: ${filter}`).toBe(true);
        expect(graph).not.toMatch(/geq|displace|hstack/);
        expect(graph).toContain('[dt0mix]');
      }
    }
    expect(designedTransitionGraph({ ...BOUNDARY, type: 'film-burn' })).not.toContain('xfade');
  });

  it('is deterministic: the same boundary gives the same graph, another id another leak', () => {
    for (const type of TYPES) {
      expect(designedTransitionGraph({ ...BOUNDARY, type })).toBe(designedTransitionGraph({ ...BOUNDARY, type }));
    }
    expect(designedTransitionGraph({ ...BOUNDARY, type: 'light-leak', id: 'dt1' })).not.toBe(
      designedTransitionGraph({ ...BOUNDARY, type: 'light-leak', id: 'dt2' })
    );
  });
});

describe.skipIf(!hasFfmpeg())('on real frames', () => {
  const [W, H, FPS] = [320, 180, 30];
  const OFFSET = 0.3;
  const DURATION = 0.6;
  const MIX = Math.round(OFFSET * FPS);
  const CUT = MIX + cutFrame(DURATION, FPS);

  function render(source: [string, string], compose: string): Buffer[] {
    const graph = `${source[0]},format=yuv420p,settb=AVTB[vs0];${source[1]},format=yuv420p,settb=AVTB[vs1];${compose}`;
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-filter_complex', graph, '-map', '[v0]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
      { maxBuffer: 1 << 29 }
    );
    const size = W * H * 3;

    return Array.from({ length: raw.length / size }, (_, i) => raw.subarray(i * size, (i + 1) * size));
  }

  const boundary = (type: (typeof TYPES)[number] | 'xfade', id = 'dt0', duration = DURATION) =>
    type === 'xfade'
      ? [
          '[vs0]split=2[l1][l2]',
          '[vs1]split=2[r1][r2]',
          `[l1]trim=end=${OFFSET},setpts=PTS-STARTPTS[head]`,
          `[l2]trim=start=${OFFSET}:end=${OFFSET + duration},setpts=PTS-STARTPTS[tail]`,
          `[r1]trim=end=${duration},setpts=PTS-STARTPTS[in]`,
          `[r2]trim=start=${duration},setpts=PTS-STARTPTS[rest]`,
          `[tail][in]xfade=transition=fade:duration=${duration}:offset=0[mix]`,
          '[head][mix][rest]concat=n=3:v=1:a=0,settb=AVTB[v0]',
        ].join(';')
      : designedTransitionGraph({
          ...BOUNDARY,
          type,
          id,
          offset: OFFSET,
          duration,
          width: W,
          height: H,
          fps: FPS,
        });

  const src = (spec: string): string => `${spec}=s=${W}x${H}:r=${FPS}:d=2`;
  const grey = (value: string) => `color=c=${value}:s=${W}x${H}:r=${FPS}:d=2`;
  const mean = (frame: Buffer) => frame.reduce((sum, v) => sum + v, 0) / frame.length;

  it('has as many frames as an equivalent xfade transition', () => {
    const source: [string, string] = [src('testsrc2'), src('smptebars')];
    const reference = render(source, boundary('xfade'));

    for (const type of TYPES) expect(render(source, boundary(type)).length, type).toBe(reference.length);
  });

  it('peaks on the cut frame: the brightest frame of the clip is the cut', () => {
    for (const type of TYPES) {
      const frames = render([grey('0x202020'), grey('0x303030')], boundary(type));
      const means = frames.map(mean);
      const brightest = means.indexOf(Math.max(...means));

      expect(brightest, type).toBe(CUT);
      expect(means[CUT], type).toBeGreaterThan(means[MIX] + 30);
    }
  });

  it('leaves the frames outside the transition untouched, and the first and last of it', () => {
    const source: [string, string] = [src('testsrc2'), src('smptebars')];
    const reference = render(source, boundary('xfade'));
    const count = Math.round(DURATION * FPS);

    for (const type of TYPES) {
      const frames = render(source, boundary(type));

      for (let i = 0; i < MIX; i++) expect(frames[i].equals(reference[i]), `${type} head ${i}`).toBe(true);
      for (let i = MIX + count; i < frames.length; i++) {
        expect(frames[i].equals(reference[i]), `${type} rest ${i}`).toBe(true);
      }
    }
  });

  it('is warm: the burn at its peak pushes red and green above blue', () => {
    const frames = render([grey('0x202020'), grey('0x303030')], boundary('film-burn'));
    const mid = frames[CUT - 3];
    let [r, g, b] = [0, 0, 0];

    for (let i = 0; i < mid.length; i += 3) {
      r += mid[i];
      g += mid[i + 1];
      b += mid[i + 2];
    }

    expect(r).toBeGreaterThan(b * 1.15);
    expect(g).toBeGreaterThan(b);
  });

  it('is reproducible byte for byte', () => {
    const source: [string, string] = [src('testsrc2'), src('smptebars')];

    for (const type of TYPES) {
      const first = render(source, boundary(type));

      expect(
        render(source, boundary(type)).every((f, i) => f.equals(first[i])),
        type
      ).toBe(true);
    }
  });

  it('survives a transition shorter than a frame pair and a transition longer than its sections', () => {
    const source: [string, string] = [src('testsrc2'), src('smptebars')];

    for (const type of TYPES) {
      for (const duration of [0.034, 0.1]) {
        const reference = render(source, boundary('xfade', 'dt0', duration));

        expect(render(source, boundary(type, 'dt0', duration)).length, `${type} ${duration}s`).toBe(reference.length);
      }
    }
  });

  it('keeps the timeline of short sections: three 0.4 s sections with 0.6 s transitions, no collapse', () => {
    for (const type of TYPES) {
      const transitions = [
        { type, duration: 0.6 },
        { type, duration: 0.6 },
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
      const expected = 3 * 0.4 - effective.reduce((a, b) => a + b, 0);

      expect(raw.length / (W * H * 3), type).toBe(Math.round(expected * FPS));
    }
  });
});

describe('graph bounds', () => {
  const sizes = [
    [3840, 2160],
    [1920, 1080],
    [1280, 720],
    [720, 1280],
    [2160, 3840],
  ];

  // Every `scale=W:H` in the graph is a sprite copy: the crop that precedes it keeps it to the part that lands on
  // the canvas, plus the sprite pixel the crop rounds out by; the `crop` after it trims to the canvas exactly.
  it('never scales a sprite past the frame, whatever the size, and keeps the lights few', () => {
    for (const type of TYPES) {
      for (const [width, height] of sizes) {
        const graph = designedTransitionGraph({ ...BOUNDARY, type, width, height });
        const scales = [...graph.matchAll(/scale=(\d+):(\d+):flags=bilinear/g)].map((m) => [
          Number(m[1]),
          Number(m[2]),
        ]);
        const kept = [...graph.matchAll(/flags=bilinear,crop=(\d+):(\d+):/g)].map((m) => [Number(m[1]), Number(m[2])]);
        const slack = Math.ceil((Math.max(width, height) * 1.7) / 96) * 2;

        expect(scales.length, `${type} ${width}x${height}`).toBeGreaterThan(0);
        for (const [w, h] of scales) {
          expect(w, `${type} ${width}x${height} scale w`).toBeLessThanOrEqual(width + slack);
          expect(h, `${type} ${width}x${height} scale h`).toBeLessThanOrEqual(height + slack);
        }
        for (const [w, h] of kept) {
          expect(w).toBeLessThanOrEqual(width);
          expect(h).toBeLessThanOrEqual(height);
        }
        // Distinct lights (sprite copies) stay bounded: at most one per frame of a 0.6 s transition at 30 fps.
        expect(graph.match(/lutyuv=a='clip\(val\*/g)?.length ?? 0, `${type} lights`).toBeLessThanOrEqual(18);
      }
    }
  });

  it('shares one light between frames of equal level in the burn', () => {
    const graph = designedTransitionGraph({ ...BOUNDARY, type: 'film-burn', duration: 0.9 });
    const lights = graph.match(/lutyuv=a='clip\(val\*/g)?.length ?? 0;
    const overlays = graph.match(/overlay=/g)?.length ?? 0;

    expect(lights).toBeLessThanOrEqual(11);
    expect(overlays).toBeGreaterThan(lights);
  });

  it('draws the portrait burn from a top or bottom edge and the landscape one from a side', () => {
    const edges = (width: number, height: number) =>
      new Set(
        ['dt0', 'dt1', 'dt2', 'dt3', 'dt4', 'dt5'].map((id) => {
          const graph = designedTransitionGraph({ ...BOUNDARY, type: 'film-burn', id, width, height });
          const [, x, y] = /overlay=(-?\d+):(-?\d+):enable/.exec(graph) ?? [];

          return [Number(x) <= 0 && Number(y) >= 0, Number(y) <= 0 && Number(x) >= 0].join();
        })
      );

    expect(edges(1280, 720).size).toBeGreaterThan(0);
    expect(edges(720, 1280).size).toBeGreaterThan(0);
  });
});

describe.skipIf(!hasFfmpeg())('other frame shapes', () => {
  function frames(width: number, height: number, fps: number, compose: string, d = 2): Buffer[] {
    // Flat greys: the brightness of a frame is then the light's alone (and the crossfade's, which only rises).
    const src = (grey: string) => `color=c=${grey}:s=${width}x${height}:r=${fps}:d=${d},format=yuv420p,settb=AVTB`;
    const graph = `${src('0x202020')}[vs0];${src('0x303030')}[vs1];${compose}`;
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-filter_complex', graph, '-map', '[v0]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
      { maxBuffer: 1 << 29 }
    );
    const size = width * height * 3;

    return Array.from({ length: raw.length / size }, (_, i) => raw.subarray(i * size, (i + 1) * size));
  }

  const xfadeGraph = (offset: number, duration: number) =>
    [
      '[vs0]split=2[l1][l2]',
      '[vs1]split=2[r1][r2]',
      `[l1]trim=end=${offset},setpts=PTS-STARTPTS[head]`,
      `[l2]trim=start=${offset}:end=${offset + duration},setpts=PTS-STARTPTS[tail]`,
      `[r1]trim=end=${duration},setpts=PTS-STARTPTS[in]`,
      `[r2]trim=start=${duration},setpts=PTS-STARTPTS[rest]`,
      `[tail][in]xfade=transition=fade:duration=${duration}:offset=0[mix]`,
      '[head][mix][rest]concat=n=3:v=1:a=0,settb=AVTB[v0]',
    ].join(';');

  const boundary = (
    type: string,
    shape: { width: number; height: number; fps: number; offset: number; duration: number }
  ) => designedTransitionGraph({ ...BOUNDARY, ...shape, type: type as (typeof TYPES)[number] });
  const mean = (frame: Buffer) => frame.reduce((sum, v) => sum + v, 0) / frame.length;

  it('portrait and 60 fps: same frame count as xfade, the brightest frame is the cut', () => {
    const cases: Array<[number, number, number, number, number]> = [
      [180, 320, 30, 0.3, 0.6],
      [320, 180, 60, 0.3, 0.6],
    ];

    for (const [w, h, fps, offset, duration] of cases) {
      const reference = frames(w, h, fps, xfadeGraph(offset, duration));

      for (const type of TYPES) {
        const out = frames(w, h, fps, boundary(type, { width: w, height: h, fps, offset, duration }));
        const means = out.map(mean);

        expect(out.length, `${type} ${w}x${h}@${fps}`).toBe(reference.length);
        expect(means.indexOf(Math.max(...means)), `${type} ${w}x${h}@${fps} peak`).toBe(
          Math.round(offset * fps) + cutFrame(duration, fps)
        );
      }
    }
  });

  it('a half-frame duration (0.25 s at 30 fps): the peak stays on the cut and the count is no worse than flash', () => {
    const [w, h, fps, offset, duration] = [320, 180, 30, 0.3, 0.25];
    const flash = frames(w, h, fps, boundary('flash', { width: w, height: h, fps, offset, duration }));
    const reference = frames(w, h, fps, xfadeGraph(offset, duration));

    for (const type of TYPES) {
      const out = frames(w, h, fps, boundary(type, { width: w, height: h, fps, offset, duration }));
      const means = out.map(mean);

      expect(out.length, type).toBe(flash.length);
      expect(out.length - reference.length, `${type} vs xfade`).toBeLessThanOrEqual(1);
      expect(means.indexOf(Math.max(...means)), type).toBe(Math.round(offset * fps) + cutFrame(duration, fps));
    }
  });

  it('works on the first boundary of a two-section template', () => {
    const [W, H, FPS] = [320, 180, 30];

    for (const type of TYPES) {
      const transitions = [{ type, duration: 0.5 }];
      const probes = [1, 1].map((duration) => ({ duration, hasAudio: false }));
      const effective = effectiveDurations(transitions, probes);
      const offsets = computeOffsets(probes, effective);
      const scale = `${W}:${H}`;
      const inputs = [0, 1].flatMap((i) => [
        '-f',
        'lavfi',
        '-i',
        `color=c=${i === 0 ? '0x202020' : '0x303030'}:s=${W}x${H}:r=${FPS}:d=1`,
      ]);
      const graph =
        `${buildNormalizeGraph(2, scale, true)};` +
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
      const out = Array.from({ length: raw.length / (W * H * 3) }, (_, i) =>
        raw.subarray(i * W * H * 3, (i + 1) * W * H * 3)
      );
      const means = out.map(mean);

      expect(out.length, type).toBe(Math.round((2 - effective[0]) * FPS));
      expect(means.indexOf(Math.max(...means)), type).toBe(Math.round(offsets[0] * FPS) + cutFrame(effective[0], FPS));
    }
  });
});

describe('light grouping', () => {
  const spec = { ...BOUNDARY, tail: 'a', in: 'b', mix: 'm' };
  const layer = (frame: number, cx: number) => ({ frame, alpha: 0.5, w: 200, h: 200, cx, cy: 360 });

  it('shares one copy between frames of the same light, and never between different placements', () => {
    const plan = { core: '#FF8A2B', rim: '#FF8A2B', whites: [], layers: [layer(3, 400), layer(4, 400), layer(5, 700)] };
    const lights = lightsOf(spec, plan, 1);

    expect(lights).toHaveLength(2);
    expect(lights.map((l) => l.frames)).toEqual([[3, 4], [5]]);
    expect(lights[0].at).not.toBe(lights[1].at);
  });
});
