// The `glitch` designed transition: a cut on the beat hidden under a digital hit. The outgoing scene
// switches to the incoming one on the midpoint frame, and a few frames either side of that switch are torn:
// the glitch graphic's row tear (editor/presets/glitch-tear.ts: seeded bands shifted sideways, held for a
// couple of frames) with an `rgbashift` colour split that follows the tear's own strength, so the hit
// builds, peaks across the cut and dies away. The frames outside the window are the plain scenes.
//
// Deterministic: the tear and the split come from one seeded stream per boundary (fnv1a32 of its id), so a
// re-render is byte-identical and two boundaries never glitch alike. Filters: split, crop, overlay (the
// tear), rgbashift, setpts: all on the on-device allowlist.

import type { Filter, FilterGraphChain } from '@/core/types';
import { seededRandom, fnv1a32 } from '../determinism/hash';
import { TEAR_HOLD, tearPlan, tearFilters } from '../../editor/presets/glitch-tear';
import { cutFrame, cutSwitch, frameCount, frameWindow } from './transition-hit';
import { fmt } from './hermite';

/** The glitch's length: about a fifth of a second, 4-8 frames. */
const GLITCH_SECONDS = 0.2;
const TEAR_BANDS = 8;
const TEAR_INTENSITY = 0.85;
/** Peak red/blue offset, as a share of the frame width (at the tear's full amplitude). */
const SPLIT_SHIFT = 0.014;

interface Timing {
  duration: number;
  fps: number;
}

/** The frames [from, to) of the transition the hit covers: around the cut frame, inside the transition. */
export function glitchWindow(timing: Timing): { from: number; to: number } {
  const total = frameCount(timing.duration, timing.fps);
  const length = Math.min(total, Math.min(8, Math.max(4, Math.round(timing.fps * GLITCH_SECONDS))));
  const from = Math.max(0, Math.min(total - length, cutFrame(timing.duration, timing.fps) - Math.floor(length / 2)));

  return { from, to: from + length };
}

export interface GlitchSpec {
  id: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  tail: string;
  in: string;
  mix: string;
}

function chainText(chain: FilterGraphChain): string {
  const inputs = (chain.inputs ?? []).map((label) => `[${label}]`).join('');
  const outputs = (chain.outputs ?? []).map((label) => `[${label}]`).join('');
  const filters = chain.filters.map((f) => (f.value === undefined ? f.type : `${f.type}=${f.value}`)).join(',');

  return `${inputs}${filters}${outputs}`;
}

// The tear's sub-graph, as text, from the stream labelled `input` to `output`.
function tearText(filters: Filter[], input: string, output: string): string {
  const chains = filters.flatMap((f) => f.graph ?? []);

  return chains
    .map((chain, i) =>
      chainText({
        ...chain,
        inputs: i === 0 ? [input] : chain.inputs,
        outputs: i === chains.length - 1 ? [output] : chain.outputs,
      })
    )
    .join(';');
}

// The red/blue split of each frame of the hit, one rgbashift per frame that moves: its offset follows the
// tear's amplitude for that frame, with a seeded sign and jitter.
function splitFilters(envelope: number[], spec: GlitchSpec, from: number, seed: number): string[] {
  const random = seededRandom(fnv1a32(`${seed}:split`));

  return envelope.flatMap((amp, i) => {
    const sign = random() < 0.5 ? -1 : 1;
    const shift = sign * Math.round(amp * spec.width * SPLIT_SHIFT * (0.5 + 0.5 * random()));

    if (shift === 0) return [];

    return [
      `rgbashift=rh=${shift}:bh=${-shift}:edge=wrap:enable=${frameWindow(from + i, from + i + 1, spec.fps, fmt)}`,
    ];
  });
}

// The shift runs on a branch laid over the window only: rgbashift converts the whole stream to RGB, and the
// frames outside the hit stay the plain scenes.
function splitStage(split: string[], labels: { id: string; input: string; out: string }, window: string): string[] {
  const [keep, shifted] = [`${labels.id}keep`, `${labels.id}shift`];

  return [
    `[${labels.input}]split=2[${keep}][${shifted}s]`,
    `[${shifted}s]${split.join(',')}[${shifted}]`,
    `[${keep}][${shifted}]overlay=0:0:enable=${window}[${labels.out}]`,
  ];
}

/** The glitch composite: [tail] + [in] → [mix]. */
export function glitchGraph(spec: GlitchSpec): string {
  const { id, fps } = spec;
  const { from, to } = glitchWindow(spec);
  const frame = { width: spec.width, height: spec.height, fps };
  const steps = Array.from({ length: to - from }, (_, i) => ({ from: (from + i) / fps, to: (from + i + 1) / fps }));
  const seed = fnv1a32(id);
  const input = { bands: TEAR_BANDS, hold: TEAR_HOLD, intensity: TEAR_INTENSITY, frame, seed, steps };
  const tear = tearFilters(input, `${id}t`);
  const split = splitFilters(tearPlan(input).envelope, spec, from, seed);
  const bare = tear.length === 0 && split.length === 0;
  const switched = bare ? spec.mix : `${id}k`;
  const torn = split.length > 0 ? `${id}torn` : spec.mix;
  const stages = [cutSwitch({ ...spec, format: fmt, out: switched })];

  if (tear.length > 0) stages.push(tearText(tear, switched, torn));

  if (split.length > 0) {
    const labels = { id, input: tear.length > 0 ? torn : switched, out: spec.mix };

    stages.push(...splitStage(split, labels, frameWindow(from, to, fps, fmt)));
  }

  return stages.join(';');
}
