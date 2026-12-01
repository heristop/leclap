/** The values one render filled into examples/motion-design/your-clip.json's six declared fields. */
export interface RunInputs {
  /** The `media` field: the clip, by its path under --assets. */
  clip: string;
  /** A `text` field: who is speaking, on the lower third's first bar and the outro card. */
  name: string;
  /** A `text` field: what they do, on the second bar. */
  role: string;
  /** A `text` field: the show, on the intro card, after the role and on the outro card. */
  show: string;
  /** A `text` field: what the speaker says, burned in as subtitles under the voice. */
  line: string;
  /** The `color` field: the name bar's fill and the cards' underline. */
  accent: string;
}

export interface DeterminismRun {
  /** The run's place in the section, from 1. */
  lane: number;
  /** The run it shows. */
  run: number;
  inputs: RunInputs;
  /** The staged clip's frame, before the template touched it: the run card's thumbnail. */
  thumb: string;
  /** The render's talk frame (STILL_TIME): what the stage shows at rest (prerender, reduced motion). */
  poster: string;
  /** The render itself, re-encoded for scroll scrubbing, with its sound for "Play with sound". */
  video: string;
  /** The first 12 hex characters of the manifest's `output.sha256`. Recorded, not shown on the stage. */
  digest: string;
}

/** The renders' length and frame rate: a 1.6 s intro, the 3.6 s clip and a 1.8 s outro, joined by 0.4 s fades. */
export const RUN_LENGTH = 6.2;
export const RUN_FPS = 30;
/** The talk frame the stage rests on, the bars landed and the speaker's eyes open: frame 120. */
export const STILL_TIME = 4;

// The two clips are free stock footage from Mixkit, downloaded at 1080p from its own CDN (assets.mixkit.co) and cut
// to 3.7 s with ffmpeg 8.1.1 (no audio, libx264 crf 21). Licence: the Mixkit Stock Video Free License
// (https://mixkit.co/license/#videoFree), free for commercial and personal projects with no attribution required; the
// section credits Mixkit anyway (NOTICE, and the web app's /legal page). The brand (Open Clinic), the speakers' names
// and roles are made up for the demo, and so are their voices: each line is synthesised with Kokoro-82M (Apache-2.0),
// run locally, and muxed onto the clip. The people filmed are stock actors; the voice is not theirs.
//
//   videos/doctor-office-clinic.mp4: "Female doctor in white coat in her office talking" (1920 × 1080, 14.2 s)
//     page https://mixkit.co/free-stock-video/female-doctor-in-white-coat-in-her-office-talking-4863/
//     file https://assets.mixkit.co/videos/4863/4863-1080.mp4
//     ffmpeg -ss 1.2 -i 4863-1080.mp4 -t 3.7 -an -c:v libx264 -crf 21 -preset slow -pix_fmt yuv420p doctor-office-cut.mp4
//     voice: Kokoro-82M (kokoro-v1.0.onnx, voices-v1.0.bin) through kokoro-onnx, 24 kHz mono, one job on stdin:
//       {"voice":"af_heart","lang":"en-us","lines":[{"id":"doctor","text":"Hi, I'm Mai Tran. Welcome to Open
//       Clinic.","speed":1.06,"out":"doctor.wav"}]} → 2.80 s
//     ffmpeg -i doctor-office-cut.mp4 -i doctor.wav -filter_complex "[1:a]adelay=400:all=1,apad[a]" -map 0:v -map "[a]"
//       -c:v copy -c:a aac -b:a 128k -ar 48000 -shortest doctor-office-clinic.mp4
//   videos/podcast-host-clinic.mp4: "Man speaking into the microphone at record studio" (1920 × 1080, 12.9 s)
//     page https://mixkit.co/free-stock-video/man-speaking-into-the-microphone-at-record-studio-2955/
//     file https://assets.mixkit.co/videos/2955/2955-1080.mp4
//     ffmpeg -ss 1 -i 2955-1080.mp4 -t 3.7 -an -c:v libx264 -crf 21 -preset slow -pix_fmt yuv420p podcast-host-cut.mp4
//     voice: {"voice":"am_michael","lang":"en-us","lines":[{"id":"host","text":"Hey, Sam Rivera here. This is Open
//       Clinic.","speed":1.12,"out":"host.wav"}]} → 2.80 s, muxed the same way into podcast-host-clinic.mp4
//   (run 3 changes only the accent, so it keeps run 2's clip and voice)
// The music is the creative kit's lofi-study.mp3 ("Lofi Study" by The_Mountain, Pixabay License, no attribution
// required; packages/leclap-creative-kit/src/music-library.ts), staged under assets/musics. The logo is the
// template's own, examples/motion-design/your-clip/open-clinic-mark.svg (drawn for the demo, fictional: a rose tile
// with an open cross and the wordmark, on a white plate), rasterised with rsvg-convert -w 740 -h 240 to
// open-clinic-mark.png and staged under assets/pictures: the corner watermark, and the cards' centred sign-off. The
// line each speaker says is the `line` field, burned in as word-lit subtitles under the voice.
//
// The renders are real, from the repository root, with the built CLI (engine 3.2.0) and mise's ffmpeg 8.1.1 (it has
// drawtext) on PATH, the clips, the music, the logo and the creative kit's bundled fonts staged under
// build/your-clip/assets-1080, each in a fresh build directory, at 1080p. Bound media resolve from the project root:
//
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets-1080 --build build/your-clip/m-o1 --manifest -q --resolution 1080p \
//     --set clip=build/your-clip/assets-1080/videos/doctor-office-clinic.mp4 --set "name=Mai Tran" \
//     --set "role=Doctor" --set "show=Health Minute" --set "accent=#FF8AAE" \
//     --set "line=Hi, I'm Mai Tran. Welcome to Open Clinic." -o build/your-clip/minute/o1.mp4
//   node packages/leclap-cli/dist/index.js render examples/motion-design/your-clip.json \
//     --assets build/your-clip/assets-1080 --build build/your-clip/m-o2 --manifest -q --resolution 1080p \
//     --set clip=build/your-clip/assets-1080/videos/podcast-host-clinic.mp4 --set "name=Sam Rivera" \
//     --set "role=Host" --set "show=Health Minute" --set "accent=#FF8AAE" \
//     --set "line=Hey, Sam Rivera here. This is Open Clinic." -o build/your-clip/minute/o2.mp4
//   (run 3: the run 2 command with --set "accent=#FFF685", into m-o3 → o3.mp4; each run once more into a second
//   build directory, m-o1-again and so on, → o1-again.mp4 …)
//   node packages/leclap-cli/dist/index.js verify build/your-clip/minute/o2.mp4.manifest.json --rerender \
//     --assets build/your-clip/assets-1080
//
// output.sha256 (both renders of each run gave the same file):
//   run1  0f75fcddc89ab0d5a415e13656d3f1a954f5351fdca30f8f003ff6f0d359afb2 (4,774,523 bytes)
//   run2  2ee13992b21981ca4a203f628416b7410bf777c49c474e6a35065c67fdf9adde (4,918,136 bytes)
//   run3  dcf18fa802f8308fb77f5b476d0e6677eed515c06ed93cd080a34281b77abd3e (4,955,002 bytes: one new accent)
// and verify --rerender rendered run 2 once more to 2ee13992b219, graph and output both matching. The stage does not print them: it states the
// repeat in words, and the evidence page and docs carry the digests.
//
// Stage videos, in public/videos/home/determinism/, from each render: 1920×1080, a keyframe every 15 frames, no
// B-frames, bt709, faststart, so a seek decodes half a second at most, with the render's sound as 96 kb/s AAC
// (muted while the scroll scrubs, heard on "Play with sound"), and square pixels: the renders carry a non-square
// sample aspect ratio tag over their 1920 × 1080 frame, which a browser would stretch to 1.58:1, so setsar=1 shows
// the frame the engine drew, at 16:9:
//   ffmpeg -i o1.mp4 -vf "scale=1920:1080:flags=lanczos,setsar=1,format=yuv420p" -c:v libx264 -profile:v high \
//     -preset slow -crf 25 -g 15 -keyint_min 15 -sc_threshold 0 -bf 0 -colorspace bt709 -color_primaries bt709 \
//     -color_trc bt709 -color_range tv -c:a aac -b:a 96k -movflags +faststart doctor-office-minute-1080p.mp4
//   (o2.mp4 → podcast-host-minute-1080p.mp4, o3.mp4 → podcast-host-accent-minute-1080p.mp4, same flags)
// Stills, as WebP, in public/images/determinism/: <name>-minute-1080p.webp (1920 px, quality 82), each render's
// frame 120 (STILL_TIME), so the poster and the scrubbed video rest on the same pixels:
// ffmpeg -i o1.mp4 -vf "select=eq(n\,120),setsar=1" -frames:v 1 -c:v libwebp -quality 82 doctor-office-minute-1080p.webp.
// doctor-office-clip.webp and podcast-host-clip.webp (192 px) are from the staged clips: the run cards' thumbnails;
// podcast-host-clip-960.webp (960 px, the cut at 0.5 s) is the clip the person swap flies into the frame.
// Every file is named after what it shows, so a cached picture of an earlier render can never stand in for a new one.
// One brand, Open Clinic (fictional, its logo on every frame), one show, Health Minute, in one accent: run 2 films
// someone else for it, run 3 changes its colour.
const BRAND = { show: 'Health Minute', accent: '#FF8AAE' } as const;

const RUN_2 = {
  clip: 'videos/podcast-host-clinic.mp4',
  name: 'Sam Rivera',
  role: 'Host',
  line: 'Hey, Sam Rivera here. This is Open Clinic.',
  ...BRAND,
} as const;

const PODCAST_HOST = {
  thumb: '/images/determinism/podcast-host-clip.webp',
  poster: '/images/determinism/podcast-host-minute-1080p.webp',
  video: '/videos/home/determinism/podcast-host-minute-1080p.mp4',
  digest: '2ee13992b219',
} as const;

export const DETERMINISM_RUNS: readonly DeterminismRun[] = [
  {
    lane: 1,
    run: 1,
    inputs: {
      clip: 'videos/doctor-office-clinic.mp4',
      name: 'Mai Tran',
      role: 'Doctor',
      line: "Hi, I'm Mai Tran. Welcome to Open Clinic.",
      ...BRAND,
    },
    thumb: '/images/determinism/doctor-office-clip.webp',
    poster: '/images/determinism/doctor-office-minute-1080p.webp',
    video: '/videos/home/determinism/doctor-office-minute-1080p.mp4',
    digest: '0f75fcddc89a',
  },
  { lane: 2, run: 2, inputs: RUN_2, ...PODCAST_HOST },
  {
    lane: 3,
    run: 3,
    inputs: { ...RUN_2, accent: '#FFF685' },
    thumb: PODCAST_HOST.thumb,
    poster: '/images/determinism/podcast-host-accent-minute-1080p.webp',
    video: '/videos/home/determinism/podcast-host-accent-minute-1080p.mp4',
    digest: 'dcf18fa802f8',
  },
];

export type FieldName = keyof RunInputs;

export const FIELD_NAMES: readonly FieldName[] = ['clip', 'name', 'role', 'show', 'line', 'accent'];

/** What a run puts in a field's slot, as the stage prints it: the clip by its file name. */
export const slotValue = (run: DeterminismRun, field: FieldName): string => {
  const value = run.inputs[field];

  if (field !== 'clip') return value;

  return value.slice(value.lastIndexOf('/') + 1);
};

const differingFields = (a: RunInputs, b: RunInputs) => FIELD_NAMES.filter((field) => a[field] !== b[field]);

/** The earlier run this one repeats with exactly one value changed, and that value's field, if it does. */
export const changeFrom = (run: DeterminismRun): { run: DeterminismRun; field: FieldName } | undefined => {
  const base = DETERMINISM_RUNS.find(
    (other) => other.lane < run.lane && differingFields(other.inputs, run.inputs).length === 1
  );

  return base && { run: base, field: differingFields(base.inputs, run.inputs)[0] };
};
