import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  designedTransitionGraph,
  DESIGNED_TRANSITION_DESCRIPTIONS,
  isDesignedTransition,
} from '@/core/motion/transitions';
import {
  computeOffsets,
  effectiveDurations,
  buildNormalizeGraph,
  buildVideoGraph,
} from '@/editor/utils/transition-graph';
import { zoomBlurOpacities } from '@/core/motion/zoom-blur-blend';
import { ZOOM_BLUR_SAMPLES, ZOOM_BLUR_STRENGTH } from '@/core/motion/transition-zoom-blur';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { TransitionSchema } from '@/schemas/effects.schemas';
import { hasFfmpeg } from './fixtures/fx-test-kit';

// The zoom-blur transition: zoom-through's scale curve with a radial zoom blur on top, peaking at the cut.

const BOUNDARY = {
  type: 'zoom-blur' as const,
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

const graphFilters = (graph: string): string[] =>
  [...graph.matchAll(/(?:^|[\];,])([a-z]+)(?=[=[,;]|$)/g)].map((m) => m[1]);

describe('zoom-blur transition: names and schema', () => {
  it('is a designed transition with a description', () => {
    expect(isDesignedTransition('zoom-blur')).toBe(true);
    expect(DESIGNED_TRANSITION_DESCRIPTIONS['zoom-blur']).toContain('blur');
    expect(TransitionSchema.safeParse({ type: 'zoom-blur', duration: 0.5, ease: 'ease-out-cubic' }).success).toBe(true);
  });
});

describe('zoom-blur transition: graph', () => {
  const graph = designedTransitionGraph(BOUNDARY);

  it('keeps zoom-through underneath: the same scale curve and the same crossfade', () => {
    const plain = designedTransitionGraph({ ...BOUNDARY, type: 'zoom-through' });
    const scales = (text: string): string[] => [...text.matchAll(/1\+0\.6\*|1\.25-0\.25\*/g)].map((m) => m[0]);

    expect(scales(plain).length).toBeGreaterThan(0);
    expect(scales(graph).slice(0, scales(plain).length)).toEqual(scales(plain));
    expect(graph).toContain('xfade=transition=fade:duration=0.6:offset=0');
    expect(graph).toContain('concat=n=3:v=1:a=0');
  });

  it('blends upscaled copies of the crossfade, the sharp frame heaviest, strongest mid-transition', () => {
    const opacities = [...graph.matchAll(/all_opacity=([\d.]+)/g)].map((m) => Number(m[1]));

    expect(opacities).toEqual(zoomBlurOpacities(ZOOM_BLUR_SAMPLES));
    expect(ZOOM_BLUR_STRENGTH).toBeGreaterThan(0.1);
    // The accumulated picture keeps most of each blend (opacity on the first input), not a fixed 1 / (k + 1).
    expect(Math.min(...opacities)).toBeGreaterThan(0.5);
    // The blur is 0 on the first and on the last frame of the transition (sin of the eased progress).
    expect(graph).toContain('sin(PI*');
  });

  it('is deterministic, device-safe text, and a fixed handful of zooms whatever the duration', () => {
    expect(designedTransitionGraph(BOUNDARY)).toBe(graph);
    for (const type of graphFilters(graph)) expect(DEVICE_FILTERS.has(type), `emits "${type}"`).toBe(true);
    expect(designedTransitionGraph({ ...BOUNDARY, duration: 1.4 }).split('zoompan=').length).toBe(
      graph.split('zoompan=').length
    );
  });
});

describe.skipIf(!hasFfmpeg())('zoom-blur transition: real frames', () => {
  const W = 320;
  const H = 180;
  const FPS = 30;
  // Four short sections (0.5 s) with transitions asked longer than the sections: the cap keeps every offset
  // increasing, so the timeline must not collapse (the known xfade short-segment hazard).
  const SECTIONS = 4;
  const SECTION_SECONDS = 0.5;

  const meanDiff = (a: Buffer, b: Buffer): number =>
    a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;

  function render(type: string, count = SECTIONS, seconds = SECTION_SECONDS): Buffer[] {
    const probes = Array.from({ length: count }, () => ({ duration: seconds, hasAudio: false }));
    const transitions = Array.from({ length: count - 1 }, () => ({ type, duration: 0.8 }));
    const durations = effectiveDurations(transitions, probes);
    const offsets = computeOffsets(probes, durations);
    const sources = Array.from({ length: count }, (_, k) => [
      '-f',
      'lavfi',
      '-i',
      `testsrc2=s=${W}x${H}:r=${FPS}:d=${seconds},hue=h=${k * 70}`,
    ]).flat();
    const graph = [
      buildNormalizeGraph(count, `${W}:${H}`, true),
      buildVideoGraph(transitions, offsets, durations, '[vout]', { scale: `${W}:${H}`, fps: FPS }),
    ].join(';');
    const raw = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        ...sources,
        '-filter_complex',
        graph,
        '-map',
        '[vout]',
        '-pix_fmt',
        'yuv420p',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 28 }
    );
    const size = W * H * 1.5;

    return Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size));
  }

  it('keeps the timeline of a sequence of short sections: every frame present, none collapsed', () => {
    const frames = render('zoom-blur');
    const plain = render('zoom-through');
    const seconds = SECTIONS * SECTION_SECONDS - (SECTIONS - 1) * (SECTION_SECONDS / 2);

    expect(frames).toHaveLength(plain.length);
    expect(Math.abs(frames.length - seconds * FPS)).toBeLessThanOrEqual(2);
  }, 90000);

  it('adds and drops no frame against zoom-through at one boundary, and starts and ends on the plain frames', () => {
    const [blur, plain] = [render('zoom-blur', 2), render('zoom-through', 2)];

    expect(blur).toHaveLength(plain.length);
    // 0.5 s sections, the transition capped to 0.25 s: it runs on frames 8..15. Its first frame is blur-free
    // up to the 4:4:4 round trip of the exact zoom (a fraction of a code value); mid-way it is far from plain.
    expect(blur[7].equals(plain[7])).toBe(true);
    expect(meanDiff(blur[8], plain[8])).toBeLessThan(0.5);
    expect(meanDiff(blur[12], plain[12])).toBeGreaterThan(3);
    expect(blur.at(-1)?.equals(plain.at(-1) as Buffer)).toBe(true);
  }, 90000);

  it("is plain on the transition's own last frame, not only on the video's", () => {
    // 1 s sections, the 0.8 s ask capped to 0.5 s: the first transition runs on frames 15..29 (its last frame is at
    // t = 14 / 30 into it, one frame short of its duration), then the second section is plain.
    const [blur, plain] = [render('zoom-blur', 2, 1), render('zoom-through', 2, 1)];

    expect(meanDiff(blur[15], plain[15])).toBeLessThan(0.5);
    expect(meanDiff(blur[22], plain[22])).toBeGreaterThan(3);
    expect(meanDiff(blur[29], plain[29])).toBeLessThan(0.5);
    expect(blur[30].equals(plain[30])).toBe(true);
  }, 90000);

  it('matches zoom-through outside the transitions and differs from it inside them (the blur)', () => {
    const [blur, plain] = [render('zoom-blur'), render('zoom-through')];
    // Each boundary is 0.25 s (7-8 frames) starting at 0.25 s, 0.5 s and 0.75 s of the output.
    const diff = (i: number): number => (blur[i].equals(plain[i]) ? 0 : 1);

    expect(blur[0].equals(plain[0])).toBe(true);
    expect(blur.slice(0, 7).every((frame, i) => frame.equals(plain[i]))).toBe(true);
    expect(diff(11)).toBe(1);
  }, 90000);
});
