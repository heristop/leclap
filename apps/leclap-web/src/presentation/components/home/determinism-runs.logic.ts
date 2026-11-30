/** The values one render filled into examples/motion-design/your-clip.json's four declared fields. */
export interface RunInputs {
  /** The `media` field: the clip, by its path under --assets. */
  clip: string;
  /** A `text` field: who is speaking, on the lower third's first bar. */
  name: string;
  /** A `text` field: what they do, on its second bar. */
  role: string;
  /** The `color` field: the name bar's accent. */
  accent: string;
}

export interface DeterminismRun {
  /** The lane's place in the section, from 1: it names the lane's scroll timeline. */
  lane: number;
  /** The run it shows. */
  run: number;
  inputs: RunInputs;
  /** The staged clip's last frame, before the template touched it. */
  thumb: string;
  /** The render's last frame: what the lane shows at rest (prerender, reduced motion). */
  poster: string;
  /** The render itself, re-encoded for scroll scrubbing. */
  video: string;
  /** The first 12 hex characters of the manifest's `output.sha256`. */
  digest: string;
}

/** The renders' length and frame rate (the template's one 3 s section at 30 fps). */
export const RUN_LENGTH = 3;
export const RUN_FPS = 30;

// The two clips are free stock footage from Mixkit, downloaded from its own CDN (assets.mixkit.co) and cut to 3.1 s
// with ffmpeg (no audio, libx264 crf 21), each at a stretch where the speaker faces the light with eyes open.
// Licence: the Mixkit Stock Video Free License (https://mixkit.co/license/#videoFree), free for commercial and
// personal projects with no attribution required; the section credits Mixkit anyway (NOTICE, and the web app's /legal page).
// The speakers' names and roles are made up for the demo: they are the text fields' values, not the people filmed.
//
//   videos/doctor-desk.mp4: "Therapist in his office talking to the camera" (a doctor at her desk, facing camera)
//     page https://mixkit.co/free-stock-video/therapist-in-his-office-talking-to-the-camera-4834/
//     file https://assets.mixkit.co/videos/4834/4834-720.mp4
//     ffmpeg -ss 5.9 -i 4834-720.mp4 -t 3.1 -an -c:v libx264 -crf 21 -preset slow -pix_fmt yuv420p doctor-desk.mp4
//   videos/podcast-host.mp4: "Man speaking into the microphone at record studio"
//     page https://mixkit.co/free-stock-video/man-speaking-into-the-microphone-at-record-studio-2955/
//     file https://assets.mixkit.co/videos/2955/2955-720.mp4
//     ffmpeg -ss 1 -i 2955-720.mp4 -t 3.1 -an -c:v libx264 -crf 21 -preset slow -pix_fmt yuv420p podcast-host.mp4
//
// The renders are real, from the repository root, with the built CLI and mise's ffmpeg 8.1.1 (it has drawtext) on
// PATH, the clips staged under build/your-clip/assets/videos with the creative kit's bundled fonts beside them, each
// in a fresh build directory:
//
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets --build build/your-clip/r1 --manifest -q \
//     --set clip=videos/doctor-desk.mp4 --set "name=Mai Tran" --set "role=Doctor, Health Minute" \
//     --set "accent=#FF8AAE" -o build/your-clip/out4/run1.mp4
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets --build build/your-clip/r2 --manifest -q \
//     --set clip=videos/podcast-host.mp4 --set "name=Sam Rivera" --set "role=Host, Open Mic" \
//     --set "accent=#FFF685" -o build/your-clip/out4/run2.mp4
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets --build build/your-clip/r3 --manifest -q \
//     --set clip=videos/podcast-host.mp4 --set "name=Sam Rivera, live" --set "role=Host, Open Mic" \
//     --set "accent=#FFF685" -o build/your-clip/out4/run3.mp4
//   node packages/leclap-cli/dist/index.js verify build/your-clip/out4/run2.mp4.manifest.json --rerender \
//     --assets build/your-clip/assets
//
// output.sha256:
//   run1        228cc60de5bcb60597fddb4daa773c23cba4291c2752a54e5fb640c0249becd5 (1,550,677 bytes)
//   run2        48a05bb5f2999fa3ac90ee56b6fa281c0d698ad1813e7c2b852d025e0c1c81eb (1,705,762 bytes)
//   run3        eb7852b35945be54530616bdb10fd12946a3b7765555e3a6dc20813e4b1d08ed (1,725,378 bytes: one new name)
// and verify --rerender rendered run 2 once more to 48a05bb5f299.
//
// Scrub videos, in public/videos/home/determinism/, from each render: 960×540, a keyframe every 15 frames, no
// B-frames, no audio, bt709, faststart, so a seek decodes half a second at most :
//   ffmpeg -i run1.mp4 -an -vf "scale=960:540:flags=lanczos,format=yuv420p" -c:v libx264 -profile:v high \
//     -preset slow -crf 25 -g 15 -keyint_min 15 -sc_threshold 0 -bf 0 -colorspace bt709 -color_primaries bt709 \
//     -color_trc bt709 -color_range tv -movflags +faststart doctor-desk-render.mp4
//   (run2.mp4 → podcast-host-render.mp4, run3.mp4 → podcast-host-live-render.mp4, same flags)
// Stills at 2.95 s, as WebP, in public/images/determinism/: <name>-render.webp (640 px) from the renders, the
// resting frame the scrub ends on; <clip>-clip.webp (192 px) from the staged clips. Every file is named after what
// it shows, so a cached picture of an earlier clip can never stand in for a new one.
const RUN_2 = {
  clip: 'videos/podcast-host.mp4',
  name: 'Sam Rivera',
  role: 'Host, Open Mic',
  accent: '#FFF685',
} as const;

const PODCAST_HOST = {
  thumb: '/images/determinism/podcast-host-clip.webp',
  poster: '/images/determinism/podcast-host-render.webp',
  video: '/videos/home/determinism/podcast-host-render.mp4',
  digest: '48a05bb5f299',
} as const;

export const DETERMINISM_RUNS: readonly DeterminismRun[] = [
  {
    lane: 1,
    run: 1,
    inputs: { clip: 'videos/doctor-desk.mp4', name: 'Mai Tran', role: 'Doctor, Health Minute', accent: '#FF8AAE' },
    thumb: '/images/determinism/doctor-desk-clip.webp',
    poster: '/images/determinism/doctor-desk-render.webp',
    video: '/videos/home/determinism/doctor-desk-render.mp4',
    digest: '228cc60de5bc',
  },
  { lane: 2, run: 2, inputs: RUN_2, ...PODCAST_HOST },
  {
    lane: 3,
    run: 3,
    inputs: { ...RUN_2, name: 'Sam Rivera, live' },
    thumb: PODCAST_HOST.thumb,
    poster: '/images/determinism/podcast-host-live-render.webp',
    video: '/videos/home/determinism/podcast-host-live-render.mp4',
    digest: 'eb7852b35945',
  },
];

export type FieldName = keyof RunInputs;

export const FIELD_NAMES: readonly FieldName[] = ['clip', 'name', 'role', 'accent'];

const differingFields = (a: RunInputs, b: RunInputs) => FIELD_NAMES.filter((field) => a[field] !== b[field]);

/** The earlier run this one repeats with exactly one value changed, and that value's field, if it does. */
export const changeFrom = (run: DeterminismRun): { run: DeterminismRun; field: FieldName } | undefined => {
  const base = DETERMINISM_RUNS.find(
    (other) => other.lane < run.lane && differingFields(other.inputs, run.inputs).length === 1
  );

  return base && { run: base, field: differingFields(base.inputs, run.inputs)[0] };
};

/** The field a line of the template excerpt declares (`"clip": { "type": …`) or fills (`{{ clip }}`), if any. */
export const slotOfLine = (line: string): FieldName | undefined =>
  FIELD_NAMES.find((name) => line.includes(`{{ ${name} }}`) || line.includes(`"${name}": { "type"`));

/** The fields a run lights in the template while it is on screen: all four, or the one value that run changes. */
export const litFields = (run: DeterminismRun): readonly FieldName[] => {
  const change = changeFrom(run);

  return change ? [change.field] : FIELD_NAMES;
};

/** A lane's vertical extent in viewport pixels. */
export interface LaneBounds {
  top: number;
  bottom: number;
}

/**
 * The 1-based lane that is lit for a focus line (a height in the viewport), or null before the first lane and
 * after the last. Lanes are stacked and never overlap, so the focus line is inside at most one of them and the
 * answer only changes when it crosses a boundary: a lane holds steady while it is under the focus, and in the
 * gap between two lanes the lane already lit stays lit, so nothing blinks off and on as the page scrolls either
 * way.
 */
export const activeLane = (lanes: readonly LaneBounds[], focus: number, current: number | null): number | null => {
  const inside = lanes.findIndex(({ top, bottom }) => focus >= top && focus <= bottom);

  if (inside >= 0) return inside + 1;

  const above = lanes.filter(({ bottom }) => bottom < focus).length;

  if (above === 0 || above === lanes.length) return null;

  // In the gap after lane `above`: keep the lit lane if it borders the gap, else the lane just passed.
  return current === above || current === above + 1 ? current : above;
};

/** A share of the pinned stage's scroll. */
export interface StepWindow {
  from: number;
  to: number;
}

/** The pinned stage opens on the template alone for this share of its scroll, and holds its end for the last. */
const WRITE_SHARE = 0.16;
const HOLD_SHARE = 0.06;

/**
 * The share of the pinned stage's scroll a lane plays in: the template first, alone, then one lane after another,
 * each over an equal stretch, then a short hold on the finished pipeline. One screen, one thing to read.
 */
export const laneWindow = (lane: number): StepWindow => {
  const span = (1 - WRITE_SHARE - HOLD_SHARE) / DETERMINISM_RUNS.length;
  const from = WRITE_SHARE + (lane - 1) * span;

  return { from, to: from + span };
};

/** The 1-based lane the pinned stage shows at a progress: none over the template, the last through the hold. */
export const laneAt = (progress: number): number | null => {
  if (progress < WRITE_SHARE) return null;

  const found = DETERMINISM_RUNS.find(({ lane }) => progress < laneWindow(lane).to);

  return (found ?? DETERMINISM_RUNS.at(-1) ?? DETERMINISM_RUNS[0]).lane;
};

/** What the pinned stage shows: the template alone, one run, or the whole pipeline at the end. */
export type PinnedStep = 'template' | 'run1' | 'run2' | 'run3' | 'all';

export const PINNED_STEPS: readonly PinnedStep[] = ['template', 'run1', 'run2', 'run3', 'all'];

/** The step a progress falls in: the hold after the last lane shows the whole pipeline. */
export const stepAt = (progress: number): PinnedStep => {
  const lane = laneAt(progress);

  if (lane === null) return 'template';

  if (progress >= laneWindow(DETERMINISM_RUNS.length).to) return 'all';

  return `run${lane}` as PinnedStep;
};
