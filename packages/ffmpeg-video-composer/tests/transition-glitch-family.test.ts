import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { designedTransitionGraph, isDesignedTransition } from '@/core/motion/transitions';
import { flashLevels } from '@/core/motion/transition-flash';
import { glitchWindow } from '@/core/motion/transition-glitch';
import { rgbSplitWindow } from '@/core/motion/transition-rgb-split';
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

// The glitch, rgb-split and flash designed transitions: beat-driven cuts that hide the switch under a hit.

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
const TYPES = ['glitch', 'rgb-split', 'flash'] as const;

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

describe('glitch family: schema and boundary', () => {
  it('registers the three names as designed transitions the schema accepts', () => {
    for (const type of TYPES) {
      expect(isDesignedTransition(type), type).toBe(true);
      expect(TransitionSchema.safeParse({ type, duration: 0.4 }).success, type).toBe(true);
    }
    expect(TransitionSchema.safeParse({ type: 'flash', color: '$color.accent' }).success).toBe(true);
    expect(TransitionSchema.safeParse({ type: 'flash', color: 'white' }).success).toBe(false);
  });

  it('carries a flash colour to the boundary, and none by default', () => {
    const sections = [{ name: 'a' }, { name: 'b' }] as Section[];

    expect(boundaryTransitions(sections, { type: 'flash', duration: 0.3, color: '#FFE08A' })[0]).toMatchObject({
      type: 'flash',
      color: '#FFE08A',
    });
    expect(boundaryTransitions(sections, { type: 'flash', duration: 0.3 })[0].color).toBeUndefined();
  });
});

describe('flash: the levels of the hit', () => {
  it('is 2-4 frames, peaks at 1 on the cut frame, then eases out', () => {
    for (const fps of [24, 30, 60]) {
      const levels = flashLevels({ duration: 0.6, fps });
      const cut = Math.round(0.3 * fps);
      const peak = levels.find((l) => l.frame === cut);

      expect(levels.length, `${fps} fps`).toBeGreaterThanOrEqual(2);
      expect(levels.length).toBeLessThanOrEqual(4);
      expect(peak?.level).toBe(1);

      const after = levels.filter((l) => l.frame > cut).map((l) => l.level);

      expect(after.length).toBeGreaterThan(0);
      expect([...after].sort((a, b) => b - a)).toEqual(after);
      expect(after.every((level) => level > 0 && level < 1)).toBe(true);
    }
  });
});

describe('flash: short transitions keep the fade-out', () => {
  it('fits the peak and at least one eased frame inside the transition', () => {
    for (const [duration, fps] of [
      [0.1, 30],
      [0.0667, 24],
      [0.15, 30],
    ]) {
      const count = Math.max(1, Math.round(duration * fps));
      const levels = flashLevels({ duration, fps });
      const peak = levels.find((l) => l.level === 1);
      const cut = Math.round((duration / 2) * fps);

      expect(
        levels.every((l) => l.frame >= 0 && l.frame < count),
        `${duration}s ${fps}fps`
      ).toBe(true);
      expect(peak, `${duration}s ${fps}fps peak`).toBeDefined();
      expect(Math.abs((peak?.frame ?? 99) - cut), `${duration}s ${fps}fps near the cut`).toBeLessThanOrEqual(1);
      expect(
        levels.some((l) => l.frame > (peak?.frame ?? 99) && l.level < 1),
        `${duration}s ${fps}fps decay`
      ).toBe(true);
    }
  });
});

describe('flash: colour alpha', () => {
  it('scales every level by the colour @alpha and parses #rgb', () => {
    const base = { ...BOUNDARY, type: 'flash' as const };
    const full = designedTransitionGraph({ ...base, color: '#FF0000' });
    const faint = designedTransitionGraph({ ...base, color: '#FF0000@0.3' });

    expect(full).not.toContain('aa=0.3');
    expect(faint).toContain('color=c=0xFF0000:');
    expect(faint).toContain('colorchannelmixer=aa=0.3');
    for (const level of flashLevels(BOUNDARY)) {
      expect(faint).toContain(`colorchannelmixer=aa=${Number((level.level * 0.3).toFixed(6))}`);
    }
    expect(designedTransitionGraph({ ...base, color: '#f00' })).toContain('color=c=0xFF0000:');
  });
});

describe('boundary colour: inherited only from the same type', () => {
  const sections = [{ name: 'a' }, { name: 'b' }] as Section[];

  it('a section drip does not paint with the global flash colour', () => {
    const [boundary] = boundaryTransitions(
      sections.map((s, i) => (i === 0 ? { ...s, transition: { type: 'drip' } } : s)) as Section[],
      {
        type: 'flash',
        color: '#FFFFFF',
      }
    );

    expect(boundary.type).toBe('drip');
    expect(boundary.color).not.toBe('#FFFFFF');
  });

  it('a section flash without a colour takes the global flash colour', () => {
    const [boundary] = boundaryTransitions(
      sections.map((s, i) => (i === 0 ? { ...s, transition: { type: 'flash' } } : s)) as Section[],
      {
        type: 'flash',
        color: '#FFE08A',
      }
    );

    expect(boundary.color).toBe('#FFE08A');
  });

  it('a section flash does not take a global drip colour', () => {
    const [boundary] = boundaryTransitions(
      sections.map((s, i) => (i === 0 ? { ...s, transition: { type: 'flash' } } : s)) as Section[],
      {
        type: 'drip',
        color: '#123456',
      }
    );

    expect(boundary.color).toBeUndefined();
  });
});

describe('graph shape', () => {
  it('flash switches on the cut frame and lays white frames, not an xfade', () => {
    const graph = designedTransitionGraph({ ...BOUNDARY, type: 'flash' });

    expect(graph).toContain('color=c=0xFFFFFF:');
    expect(graph).toContain("overlay=0:0:enable='gte(t,0.283333)'");
    expect(graph).not.toContain('xfade');
    expect(graph).toContain('[dt0mix]');
  });

  it('flash takes its colour from the boundary and never lets a bad value into the graph', () => {
    expect(designedTransitionGraph({ ...BOUNDARY, type: 'flash', color: '#ffe08a' })).toContain('color=c=0xFFE08A:');
    expect(designedTransitionGraph({ ...BOUNDARY, type: 'flash', color: 'red;movie=x' })).toContain(
      'color=c=0xFFFFFF:'
    );
  });

  it('rgb-split wipes each colour plane on its own edge, red first and blue last', () => {
    const graph = designedTransitionGraph({ ...BOUNDARY, type: 'rgb-split' });

    for (const mixer of ['rr=1:gg=0:bb=0', 'rr=0:gg=1:bb=0', 'rr=0:gg=0:bb=1']) {
      expect(graph).toContain(`colorchannelmixer=${mixer}`);
    }
    expect(graph).toContain('blend=all_mode=addition');
    expect(graph.match(/alphamerge/g)).toHaveLength(3);
    expect(graph.indexOf('rr=1:gg=0:bb=0')).toBeLessThan(graph.indexOf('rr=0:gg=0:bb=1'));
  });

  it('glitch tears the frame and splits the channels around the cut, seeded per boundary', () => {
    const graph = designedTransitionGraph({ ...BOUNDARY, type: 'glitch' });

    expect([...filtersOf(graph)]).toEqual(expect.arrayContaining(['crop', 'overlay', 'rgbashift']));
    expect(graph).toContain("overlay=0:0:enable='gte(t,0.283333)'");
    expect(graph).toBe(designedTransitionGraph({ ...BOUNDARY, type: 'glitch' }));
    expect(graph).not.toBe(
      designedTransitionGraph({ ...BOUNDARY, id: 'dt1', type: 'glitch' }).replaceAll('dt1', 'dt0')
    );
  });

  it('glitch window straddles the cut and stays inside the transition', () => {
    const { from, to } = glitchWindow({ duration: 0.6, fps: 30 });

    expect(from).toBeLessThan(9);
    expect(to).toBeGreaterThan(9);
    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeLessThanOrEqual(18);
    expect(glitchWindow({ duration: 0.1, fps: 30 }).to).toBeLessThanOrEqual(3);
  });

  it('lower to on-device filters only, on the default curve and a spring', () => {
    for (const type of TYPES) {
      for (const ease of [undefined, 'spring(300, 26, 1, 0)']) {
        const graph = designedTransitionGraph({ ...BOUNDARY, type, ease });

        for (const filter of filtersOf(graph)) expect(DEVICE_FILTERS.has(filter), `${type}: ${filter}`).toBe(true);
        expect(graph).not.toMatch(/geq|displace|hstack/);
      }
    }
  });
});

describe.skipIf(!hasFfmpeg())('on real frames', () => {
  const [W, H, FPS] = [320, 180, 30];
  const OFFSET = 0.3;
  const DURATION = 0.6;
  // Frame index of the first frame of the mix, and of the cut inside it.
  const MIX = Math.round(OFFSET * FPS);
  const CUT = MIX + Math.round((DURATION / 2) * FPS);

  function render(
    source: [string, string],
    type: (typeof TYPES)[number] | 'plain-cut',
    id = 'dt0',
    at?: number
  ): Buffer[] {
    const boundary = { ...BOUNDARY, id, offset: OFFSET, duration: DURATION, width: W, height: H, fps: FPS };
    // `plain-cut`: the glitch's own switch with no hit over it, the reference the hit is measured against.
    const compose =
      type === 'plain-cut' ? plainCut(boundary.duration, at) : designedTransitionGraph({ ...boundary, type });
    const graph = `${source[0]},format=yuv420p,settb=AVTB[vs0];${source[1]},format=yuv420p,settb=AVTB[vs1];${compose}`;
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-filter_complex', graph, '-map', '[v0]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
      { maxBuffer: 1 << 29 }
    );
    const size = W * H * 3;

    return Array.from({ length: raw.length / size }, (_, i) => raw.subarray(i * size, (i + 1) * size));
  }

  // The same head / tail / in / rest assembly as a designed boundary, the incoming scene switched on at the midpoint.
  function plainCut(duration: number, at = Math.round((duration / 2) * FPS)): string {
    return [
      'split=2[l1][l2]'.replace(/^/, '[vs0]'),
      '[vs1]split=2[r1][r2]',
      `[l1]trim=end=${OFFSET},setpts=PTS-STARTPTS[head]`,
      `[l2]trim=start=${OFFSET}:end=${OFFSET + duration},setpts=PTS-STARTPTS[tail]`,
      `[r1]trim=end=${duration},setpts=PTS-STARTPTS[in]`,
      `[r2]trim=start=${duration},setpts=PTS-STARTPTS[rest]`,
      `[tail][in]overlay=0:0:enable='gte(t,${(at - 0.5) / FPS})'[mix]`,
      '[head][mix][rest]concat=n=3:v=1:a=0,settb=AVTB[v0]',
    ].join(';');
  }

  const grey = (value: string) => `color=c=${value}:s=${W}x${H}:r=${FPS}:d=2`;
  const mean = (frame: Buffer) => frame.reduce((sum, v) => sum + v, 0) / frame.length;

  it('flash: untouched around it, a full white frame on the cut, a short fade out', () => {
    const frames = render([grey('0x202020'), grey('0x303030')], 'flash');

    // 0.3 s head + 0.6 s transition + 1.4 s rest... the incoming clip's tail after the transition.
    expect(frames.length).toBe(Math.round((OFFSET + DURATION + (2 - DURATION)) * FPS));
    expect(mean(frames[2])).toBeCloseTo(32, -1);
    expect(mean(frames[MIX])).toBeCloseTo(32, -1);
    expect(mean(frames[CUT])).toBeGreaterThan(250);
    expect(mean(frames[CUT + 1])).toBeGreaterThan(60);
    expect(mean(frames[CUT + 1])).toBeLessThan(250);
    expect(mean(frames[CUT + 5])).toBeCloseTo(48, -1);
    expect(mean(frames.at(-1) as Buffer)).toBeCloseTo(48, -1);
  });

  it('rgb-split: the red edge leads, green follows, blue trails, then the next scene is clean', () => {
    const frames = render([grey('0xFFFFFF'), grey('0x000000')], 'rgb-split');
    const mid = frames[CUT];
    const row = (H / 2) * W * 3;
    // First x, from the left, where a channel is still the outgoing scene (bright).
    const edge = (channel: number) => {
      for (let x = 0; x < W; x++) if (mid[row + x * 3 + channel] > 128) return x;

      return W;
    };

    expect(mean(frames[MIX])).toBeGreaterThan(250);
    expect(edge(0)).toBeGreaterThan(edge(1));
    expect(edge(1)).toBeGreaterThan(edge(2));
    expect(edge(2)).toBeGreaterThan(0);
    expect(edge(0)).toBeLessThan(W);
    expect(mean(frames[MIX + Math.round(DURATION * FPS)])).toBeLessThan(4);
    expect(mean(frames.at(-1) as Buffer)).toBeLessThan(4);
  });

  it('rgb-split: every plane has landed by the last frame of the transition, planes offset before', () => {
    for (const duration of [0.4, 0.6]) {
      const boundary = {
        ...BOUNDARY,
        type: 'rgb-split' as const,
        offset: OFFSET,
        duration,
        width: W,
        height: H,
        fps: FPS,
      };
      const graph =
        `${grey('0xFFFFFF')},format=yuv420p,settb=AVTB[vs0];${grey('0x000000')},format=yuv420p,settb=AVTB[vs1];` +
        designedTransitionGraph(boundary);
      const raw = execFileSync(
        'ffmpeg',
        ['-v', 'error', '-filter_complex', graph, '-map', '[v0]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
        { maxBuffer: 1 << 29 }
      );
      const size = W * H * 3;
      const frames = Array.from({ length: raw.length / size }, (_, i) => raw.subarray(i * size, (i + 1) * size));
      const count = Math.round(duration * FPS);
      // Brightest sample of the whole right-hand strip: any leftover of the outgoing scene shows there.
      const rightEdge = (frame: Buffer) => {
        let max = 0;

        for (let y = 0; y < H; y++) {
          for (let x = W - 24; x < W; x++) {
            const p = (y * W + x) * 3;

            max = Math.max(max, frame[p], frame[p + 1], frame[p + 2]);
          }
        }

        return max;
      };

      for (let i = MIX + count - 1; i < frames.length; i++) {
        expect(rightEdge(frames[i]), `${duration}s: frame ${i - MIX} of the window and after`).toBeLessThan(8);
      }
      // Inside the window the planes are still on their way: some right-edge frame is not yet clean.
      expect(rightEdge(frames[MIX + Math.round(count / 2)]), `${duration}s mid-window`).toBeGreaterThan(100);
    }
  });

  it('rgb-split: frames outside the moving-edge window are the plain scenes, byte for byte', () => {
    const source: [string, string] = [`testsrc2=s=${W}x${H}:r=${FPS}:d=2`, `smptebars=s=${W}x${H}:r=${FPS}:d=2`];
    const { from, to } = rgbSplitWindow({ duration: DURATION, fps: FPS });
    const frames = render(source, 'rgb-split');
    const plain = render(source, 'plain-cut', 'dt0', to);

    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeLessThanOrEqual(Math.round(DURATION * FPS));
    expect(to).toBeGreaterThan(from);
    for (let i = 0; i < MIX + from; i++) expect(frames[i].equals(plain[i]), `frame ${i} before`).toBe(true);
    for (let i = MIX + to; i < frames.length; i++) expect(frames[i].equals(plain[i]), `frame ${i} after`).toBe(true);
    expect(frames[MIX + Math.floor((from + to) / 2)].equals(plain[MIX + Math.floor((from + to) / 2)])).toBe(false);
  });

  it('glitch: clean outside the hit window, torn inside it, and reproducible', () => {
    const source: [string, string] = [`testsrc2=s=${W}x${H}:r=${FPS}:d=2`, `smptebars=s=${W}x${H}:r=${FPS}:d=2`];
    const frames = render(source, 'glitch');
    // The same cut with nothing laid over it: the flash's graph minus its white is the plain switch.
    const plain = render(source, 'plain-cut');
    const { from, to } = glitchWindow({ duration: DURATION, fps: FPS });
    const same = (i: number) => frames[i].equals(plain[i]);

    expect(frames.length).toBe(plain.length);
    for (let i = 0; i < MIX + from; i++) expect(same(i), `frame ${i} before the hit`).toBe(true);
    for (let i = MIX + to; i < frames.length; i++) expect(same(i), `frame ${i} after the hit`).toBe(true);
    expect(Array.from({ length: to - from }, (_, k) => same(MIX + from + k)).some((s) => !s)).toBe(true);
    expect(render(source, 'glitch').every((f, i) => f.equals(frames[i]))).toBe(true);
  });

  it('keeps the timeline of short sections: three 0.4 s sections, two boundaries, no collapse', () => {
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
        {
          maxBuffer: 1 << 29,
        }
      );

      expect(effective, type).toEqual([0.2, 0.2]);
      expect(raw.length / (W * H * 3), type).toBe(Math.round((1.2 - 0.4) * FPS));
    }
  });
});
