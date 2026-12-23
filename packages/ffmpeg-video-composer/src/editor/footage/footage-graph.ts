// Footage edits lowered into the section's own filtergraph: the kept source windows (trim/atrim +
// concat), the HDR tone-map, and B-roll cutaways (overlay with an enable window, audio a/b/mix) run on
// the main clip BEFORE the section's usual chain (scale, grade, text…), which then reads the edited
// stream. Every filter here is on the on-device allowlist except the tone-map, which the director only
// requests when the build has zscale/tonemap (director/footage-plan.ts). Pure: same plan, same graph.

import type { KeepRange } from '@/core/types';
import DefaultConfig from '@/core/default.config';
import { TONEMAP_CHAIN } from '@/core/footage/analyzer';
import { cutawayAudio, cutawayVideo, type FootageLegs as Legs, type ResolvedCutaway } from './cutaway-graph';

export type { ResolvedCutaway } from './cutaway-graph';

export interface FootageAudioFormat {
  sampleRate: number | string;
  channelLayout: string;
}

export interface FootageGraphInput {
  /** Input index of the main clip's video. */
  videoIn: number;
  /** The main audio pad (`0:a`, `2:a`), or null when the clip has none (silence is generated). */
  audioIn: string | null;
  keep?: KeepRange[];
  /**
   * Seconds of equal-power crossfade at every join of the audio. Each leg reads half of it past the cut
   * (the cut sits in a dip, so it is room tone) and acrossfade overlaps the legs by it: the audio lasts exactly
   * the kept seconds, and the join never drops below the room tone the way a fade through zero does.
   */
  joinFade?: number;
  /** Output frame rate, the grid the picture legs are cut on under a join fade (see pictureWindows). */
  fps?: number;
  tonemap?: boolean;
  cutaways: ResolvedCutaway[];
  /** Output frame `W:H`; the main clip is framed to it before a cutaway composites over it. */
  scale: string;
  /** How the main clip is framed when cutaways need it at the output size. */
  frameFit: 'cover' | 'contain';
  audioFormat: FootageAudioFormat;
  /** The section's `-af` chain (effect, fades) without apad, folded into the graph; '' for none. */
  audioChain: string;
  /** Pad the clip's own audio with silence up to `length` (the -af apad of an unedited section). */
  padAudio: boolean;
  /** The edited section length when known: the audio leg is bounded to it. */
  length?: number;
  /** The section graph as built: the linear chain, or the complex graph and its final pad. */
  filtersList: string[];
  filtersMapList: string[];
  mapsList: string[];
}

function silence(format: FootageAudioFormat, seconds?: number): string {
  const trim = seconds === undefined ? '' : `,atrim=duration=${seconds}`;

  return `anullsrc=r=${format.sampleRate}:cl=${format.channelLayout}${trim}`;
}

// The window a leg reads: half a crossfade past each join it takes part in.
function audioWindow(input: FootageGraphInput, keep: KeepRange[], index: number): KeepRange {
  const half = (input.joinFade ?? 0) / 2;
  const [from, to] = keep[index];

  return [
    Number((index > 0 ? from - half : from).toFixed(4)),
    Number((index < keep.length - 1 ? to + half : to).toFixed(4)),
  ];
}

// The picture windows of a crossfaded take. A crossfaded audio track cannot be padded leg by leg the way concat
// pads one, so legs rounded to frames on their own would let the picture drift off the sound, a fraction of a frame
// per join (150 ms over a hundred). Each leg takes the frames that bring the picture to the seconds of audio joined
// so far instead: never more than half a frame apart. Bounds sit half a frame before the frame they name.
function pictureWindows(keep: KeepRange[], fps: number): KeepRange[] {
  let joined = 0;

  return keep.map(([from, to]) => {
    const first = Math.round(from * fps);
    const shown = Math.round(joined * fps);
    joined += to - from;
    const frames = Math.round(joined * fps) - shown;

    return [
      Number((Math.max(0, first - 0.5) / fps).toFixed(4)),
      Number((Math.max(0, first + frames - 0.5) / fps).toFixed(4)),
    ];
  });
}

// The acrossfade chain that joins the audio legs, each pair overlapping by the join fade.
function crossfades(input: FootageGraphInput, count: number): string[] {
  const fade = input.joinFade ?? 0;

  return Array.from({ length: count - 1 }, (_, i) => {
    const left = i === 0 ? 'fk0a' : `fkx${i - 1}`;
    const out = i === count - 2 ? 'fka' : `fkx${i}`;

    return `[${left}][fk${i + 1}a]acrossfade=d=${fade}:c1=qsin:c2=qsin[${out}]`;
  });
}

interface KeepWindows {
  picture: KeepRange[];
  sound: KeepRange[];
  /** The filter that puts the picture on its output frames before it is cut, when the audio crossfades. */
  grid: string;
}

function keepWindows(input: FootageGraphInput, keep: KeepRange[], crossfaded: boolean): KeepWindows {
  if (!crossfaded) return { picture: keep, sound: keep, grid: '' };

  const fps = input.fps ?? DefaultConfig.FPS;

  return {
    picture: pictureWindows(keep, fps),
    sound: keep.map((_, i) => audioWindow(input, keep, i)),
    grid: `fps=${fps},`,
  };
}

// The concat of several legs: picture and sound together, or the picture alone when the sound crossfades.
function joinLegs(input: FootageGraphInput, count: number, crossfaded: boolean): string[] {
  const audioInConcat = input.audioIn !== null && !crossfaded;
  const pads = Array.from({ length: count }, (_, i) => `[fk${i}v]${audioInConcat ? `[fk${i}a]` : ''}`).join('');

  return [
    `${pads}concat=n=${count}:v=1:a=${audioInConcat ? 1 : 0}[fkv]${audioInConcat ? '[fka]' : ''}`,
    ...(crossfaded ? crossfades(input, count) : []),
  ];
}

// Kept windows: one trim/atrim leg per window, joined by a single concat (or used as-is for one window).
function keepLegs(input: FootageGraphInput, keep: KeepRange[]): Legs {
  const total = keep.reduce((sum, [from, to]) => sum + (to - from), 0);
  const withAudio = input.audioIn !== null;
  // One window feeds the edited legs directly; several get numbered legs and a concat.
  function label(i: number, kind: 'v' | 'a'): string {
    return keep.length === 1 ? `fk${kind}` : `fk${i}${kind}`;
  }

  const crossfaded = withAudio && keep.length > 1 && (input.joinFade ?? 0) > 0;
  const { picture, sound, grid } = keepWindows(input, keep, crossfaded);
  const nodes = keep.flatMap((_, i) => [
    `[${input.videoIn}:v]${grid}trim=start=${picture[i][0]}:end=${picture[i][1]},setpts=PTS-STARTPTS[${label(i, 'v')}]`,
    ...(withAudio
      ? [`[${input.audioIn}]atrim=start=${sound[i][0]}:end=${sound[i][1]},asetpts=PTS-STARTPTS[${label(i, 'a')}]`]
      : []),
  ]);

  if (keep.length > 1) nodes.push(...joinLegs(input, keep.length, crossfaded));

  if (!withAudio) nodes.push(`${silence(input.audioFormat, Number(total.toFixed(3)))}[fka]`);

  return { nodes, video: 'fkv', audio: 'fka' };
}

function sourceLegs(input: FootageGraphInput): Legs {
  if (input.keep && input.keep.length > 0) return keepLegs(input, input.keep);

  if (input.audioIn !== null) return { nodes: [], video: `${input.videoIn}:v`, audio: input.audioIn };

  return { nodes: [`${silence(input.audioFormat)}[fsil]`], video: `${input.videoIn}:v`, audio: 'fsil' };
}

// The section graph reading the edited video leg instead of the raw input: the linear chain becomes one
// node; a complex graph has its main-clip references re-pointed (split when it reads the clip twice).
function sectionNodes(input: FootageGraphInput, video: string): { nodes: string[]; pad: string } {
  if (input.filtersMapList.length === 0) {
    const chain = input.filtersList.length > 0 ? input.filtersList.join(',') : 'null';

    return { nodes: [`[${video}]${chain}[fvout]`], pad: 'fvout' };
  }

  const raw = `[${input.videoIn}:v]`;
  const uses = input.filtersMapList.join(';').split(raw).length - 1;

  if (uses === 0) {
    throw new Error('footage edits (keep/trimSilence/cutaways/HDR) need the section graph to read the main clip');
  }

  const labels = Array.from({ length: uses }, (_, i) => (uses === 1 ? `[${video}]` : `[fsv${i}]`));
  let next = 0;
  const graph = input.filtersMapList.join(';').replaceAll(raw, () => labels[next++]);
  const split = uses > 1 ? [`[${video}]split=${uses}${labels.join('')}`] : [];

  return { nodes: [...split, graph], pad: input.mapsList.at(-1) ?? '' };
}

function tonemapLeg(legs: Legs, tonemap: boolean | undefined): Legs {
  if (!tonemap) return legs;

  return { ...legs, nodes: [...legs.nodes, `[${legs.video}]${TONEMAP_CHAIN}[ftm]`], video: 'ftm' };
}

// The section's audio effect/fades, then the leg bounded to the section length. An unbounded audio
// leg (apad, or the infinite blank track) inside a complex graph never lets `-shortest` end the
// encode on FFmpeg 6.x, so padding is `apad=whole_dur` and the leg is cut with atrim.
function audioTail(legs: Legs, input: FootageGraphInput): Legs {
  const length = input.length;
  const bound =
    length === undefined ? [] : [...(input.padAudio ? [`apad=whole_dur=${length}`] : []), `atrim=duration=${length}`];
  const chain = [...(input.audioChain === '' ? [] : [input.audioChain]), ...bound].join(',');

  if (chain === '') return legs;

  return { ...legs, nodes: [...legs.nodes, `[${legs.audio}]${chain}[faout]`], audio: 'faout' };
}

/** True when the plan changes the section graph at all (so untouched sections stay byte-identical). */
export function hasFootageGraph(plan: { keep?: KeepRange[]; tonemap?: boolean; cutaways: unknown[] }): boolean {
  return Boolean(plan.keep?.length) || Boolean(plan.tonemap) || plan.cutaways.length > 0;
}

/** The `-filter_complex … -map [video] -map [audio]` arguments of a section with footage edits. */
export function footageFilterArgs(input: FootageGraphInput): string {
  const source = tonemapLeg(sourceLegs(input), input.tonemap);
  const withVideo = cutawayVideo(source, input);
  const withAudio = audioTail(cutawayAudio(withVideo, input), input);
  const section = sectionNodes(input, withAudio.video);
  const graph = [...withAudio.nodes, ...section.nodes].join(';');
  // An untouched input pad (`0:a`) is mapped as a stream specifier, a graph output as `[label]`.
  const audioMap = withAudio.audio.includes(':') ? withAudio.audio : `[${withAudio.audio}]`;

  return ` -filter_complex "${graph}" -map [${section.pad}] -map ${audioMap} `;
}
