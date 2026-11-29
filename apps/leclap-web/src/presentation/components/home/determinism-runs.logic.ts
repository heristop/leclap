/** The values one render filled into examples/motion-design/your-clip.json's three declared fields. */
export interface RunInputs {
  /** The `media` field: the clip, by its path under --assets. */
  clip: string;
  /** The `text` field: the line over the clip. */
  title: string;
  /** The `color` field: the title bar's accent. */
  accent: string;
}

export interface DeterminismRun {
  run: number;
  inputs: RunInputs;
  /** The source clip's own frame at 2.4 s, before the template touched it. */
  thumb: string;
  /** The render's frame at 2.4 s. */
  poster: string;
  /** The first 12 hex characters of the manifest's `output.sha256`. */
  digest: string;
}

// The two clips are openly licensed footage from the Blender Foundation's open movies, taken from the foundation's
// own server and cut to 3.1 s with ffmpeg (no audio, libx264 crf 20):
//
//   Sintel (trailer) (c) copyright Blender Foundation | durian.blender.org, CC BY 3.0
//     https://download.blender.org/durian/trailer/sintel_trailer-720p.mp4
//     ffmpeg -ss 20.6 -i sintel_trailer-720p.mp4 -t 3.1 -an -vf crop=1280:544:0:88 … videos/sintel.mp4
//     (the crop removes the letterbox baked into the trailer)
//   Tears of Steel (CC) Blender Foundation | mango.blender.org, CC BY 3.0
//     https://download.blender.org/demo/movies/ToS/tears_of_steel_720p.mov
//     ffmpeg -ss 294 -i tears_of_steel_720p.mov -t 14 …, then -ss 9.0 -t 3.1 … videos/tears-of-steel.mp4
//
// Both licences ask for attribution: the section prints the credit line under the runs (determinism.proof.credit).
//
// The renders are real, from the repository root, with the built CLI and mise's ffmpeg 8.1.1 (it has drawtext),
// the clips staged under build/your-clip/assets/videos with the creative kit's bundled fonts beside them:
//
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets --build build/your-clip/b1 --manifest -q \
//     --set clip=videos/sintel.mp4 --set "title=The search begins" --set "accent=#FF8AAE" -o build/your-clip/out/run1.mp4
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets --build build/your-clip/b2 --manifest -q \
//     --set clip=videos/tears-of-steel.mp4 --set "title=Memory overwrite" --set "accent=#FFF685" \
//     -o build/your-clip/out/run2.mp4
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets --build build/your-clip/b2-again --manifest -q \
//     --set clip=videos/tears-of-steel.mp4 --set "title=Memory overwrite" --set "accent=#FFF685" \
//     -o build/your-clip/out/run2-again.mp4
//   node packages/leclap-cli/dist/index.js verify build/your-clip/out/run2.mp4.manifest.json --rerender \
//     --assets build/your-clip/assets
//
// output.sha256: run1 37c3d40bc030…, run2 6ef504d3fdb8…, run2-again 6ef504d3fdb8… (the same 2,138,221 bytes, from a
// fresh build directory), and verify --rerender rendered run 2 once more to the same output digest. Frames at 2.4 s,
// as WebP, in public/images/determinism/ (render-*.webp from the outputs, clip-*.webp from the staged clips).
const RUN_2 = { clip: 'videos/tears-of-steel.mp4', title: 'Memory overwrite', accent: '#FFF685' } as const;

export const DETERMINISM_RUNS: readonly DeterminismRun[] = [
  {
    run: 1,
    inputs: { clip: 'videos/sintel.mp4', title: 'The search begins', accent: '#FF8AAE' },
    thumb: '/images/determinism/clip-1.webp',
    poster: '/images/determinism/render-1.webp',
    digest: '37c3d40bc030',
  },
  {
    run: 2,
    inputs: RUN_2,
    thumb: '/images/determinism/clip-2.webp',
    poster: '/images/determinism/render-2.webp',
    digest: '6ef504d3fdb8',
  },
  {
    run: 3,
    inputs: RUN_2,
    thumb: '/images/determinism/clip-2.webp',
    poster: '/images/determinism/render-2.webp',
    digest: '6ef504d3fdb8',
  },
];

export const sameInputs = (a: RunInputs, b: RunInputs): boolean =>
  a.clip === b.clip && a.title === b.title && a.accent === b.accent;

/** The earlier run that took exactly these inputs, if this one repeats it. */
export const firstRunWithSameInputs = (run: DeterminismRun): DeterminismRun | undefined =>
  DETERMINISM_RUNS.find((other) => other.run < run.run && sameInputs(other.inputs, run.inputs));

export type FieldName = keyof RunInputs;

export const FIELD_NAMES: readonly FieldName[] = ['clip', 'title', 'accent'];

/** The field a line of the template excerpt declares (`"clip": { "type": …`) or fills (`{{ clip }}`), if any. */
export const slotOfLine = (line: string): FieldName | undefined =>
  FIELD_NAMES.find((name) => line.includes(`{{ ${name} }}`) || line.includes(`"${name}": { "type"`));
