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
  run: number;
  inputs: RunInputs;
  /** The staged clip's own frame at 2.4 s, before the template touched it. */
  thumb: string;
  /** The render's frame at 2.4 s. */
  poster: string;
  /** The first 12 hex characters of the manifest's `output.sha256`. */
  digest: string;
}

// The two clips are free stock footage from Mixkit, downloaded from its own CDN (assets.mixkit.co) and cut to 3.1 s
// with ffmpeg (no audio, libx264 crf 21). Licence: the Mixkit Stock Video Free License
// (https://mixkit.co/license/#videoFree), free for commercial and personal projects with no attribution required;
// the section credits Mixkit anyway (determinism.proof.credit). The speakers' names and roles are made up for the
// demo: they are the text fields' values, not the people in the footage.
//
//   videos/podcast-guest.mp4: "A mature beautiful woman talking lively to the microphone in a podcast setting"
//     page https://mixkit.co/free-stock-video/a-mature-beautiful-woman-talking-lively-to-the-microphone-in-52184/
//     file https://assets.mixkit.co/videos/52184/52184-720.mp4
//     ffmpeg -ss 4.5 -i 52184-720.mp4 -t 3.1 -an -c:v libx264 -crf 21 -preset slow -pix_fmt yuv420p podcast-guest.mp4
//   videos/studio-vlogger.mp4: "Vlogger speaking in front of his camera"
//     page https://mixkit.co/free-stock-video/vlogger-speaking-in-front-of-his-camera-41270/
//     file https://assets.mixkit.co/videos/41270/41270-720.mp4
//     ffmpeg -ss 4 -i 41270-720.mp4 -t 3.1 -an -c:v libx264 -crf 21 -preset slow -pix_fmt yuv420p studio-vlogger.mp4
//
// The renders are real, from the repository root, with the built CLI and mise's ffmpeg 8.1.1 (it has drawtext),
// the clips staged under build/your-clip/assets/videos with the creative kit's bundled fonts beside them:
//
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets --build build/your-clip/b1 --manifest -q \
//     --set clip=videos/podcast-guest.mp4 --set "name=Claire Martin" --set "role=Host, Open Mic" \
//     --set "accent=#FF8AAE" -o build/your-clip/out/run1.mp4
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets --build build/your-clip/b2 --manifest -q \
//     --set clip=videos/studio-vlogger.mp4 --set "name=Sam Okafor" --set "role=Creator, Desk Notes" \
//     --set "accent=#FFF685" -o build/your-clip/out/run2.mp4
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets --build build/your-clip/b2-again --manifest -q \
//     --set clip=videos/studio-vlogger.mp4 --set "name=Sam Okafor" --set "role=Creator, Desk Notes" \
//     --set "accent=#FFF685" -o build/your-clip/out/run2-again.mp4
//   node packages/leclap-cli/dist/index.js verify build/your-clip/out/run2.mp4.manifest.json --rerender \
//     --assets build/your-clip/assets
//
// output.sha256: run1 0c27584e346e…, run2 7809f6413d80…, run2-again 7809f6413d80… (the same 1,263,397 bytes, from a
// fresh build directory), and verify --rerender rendered run 2 once more to the same output digest. Frames at 2.4 s,
// as WebP, in public/images/determinism/ (<clip>-render.webp from the outputs, <clip>-clip.webp from the staged
// clips). They are named after the clip, so a cached frame of an earlier clip can never stand in for a new one.
const RUN_2 = {
  clip: 'videos/studio-vlogger.mp4',
  name: 'Sam Okafor',
  role: 'Creator, Desk Notes',
  accent: '#FFF685',
} as const;

export const DETERMINISM_RUNS: readonly DeterminismRun[] = [
  {
    run: 1,
    inputs: { clip: 'videos/podcast-guest.mp4', name: 'Claire Martin', role: 'Host, Open Mic', accent: '#FF8AAE' },
    thumb: '/images/determinism/podcast-guest-clip.webp',
    poster: '/images/determinism/podcast-guest-render.webp',
    digest: '0c27584e346e',
  },
  {
    run: 2,
    inputs: RUN_2,
    thumb: '/images/determinism/studio-vlogger-clip.webp',
    poster: '/images/determinism/studio-vlogger-render.webp',
    digest: '7809f6413d80',
  },
  {
    run: 3,
    inputs: RUN_2,
    thumb: '/images/determinism/studio-vlogger-clip.webp',
    poster: '/images/determinism/studio-vlogger-render.webp',
    digest: '7809f6413d80',
  },
];

export type FieldName = keyof RunInputs;

export const FIELD_NAMES: readonly FieldName[] = ['clip', 'name', 'role', 'accent'];

export const sameInputs = (a: RunInputs, b: RunInputs): boolean => FIELD_NAMES.every((field) => a[field] === b[field]);

/** The earlier run that took exactly these inputs, if this one repeats it. */
export const firstRunWithSameInputs = (run: DeterminismRun): DeterminismRun | undefined =>
  DETERMINISM_RUNS.find((other) => other.run < run.run && sameInputs(other.inputs, run.inputs));

/** The field a line of the template excerpt declares (`"clip": { "type": …`) or fills (`{{ clip }}`), if any. */
export const slotOfLine = (line: string): FieldName | undefined =>
  FIELD_NAMES.find((name) => line.includes(`{{ ${name} }}`) || line.includes(`"${name}": { "type"`));
