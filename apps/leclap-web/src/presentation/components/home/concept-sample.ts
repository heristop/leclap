// The sample the concept moment is made of: examples/motion-design/formats.json, the sample published at
// /showcase?sample=formats. One story composed three times (16:9, 9:16, 1:1), so the same template carries the
// render, the fan-out and the digests. concept-sample.test.ts holds every value here against the template.
//
// The excerpt is that template's real JSON, trimmed to what reaches the screen: the music mix, every section,
// every text it shows and the title's size per format. Lines stay within 51 characters so the pane never wraps on desktop.
//
// Renders and digests: `leclap render formats.json --formats all --manifest -o formats.mp4`, run from
// examples/motion-design with FFmpeg 8.1.1 (mise) on Node 24, then run again into a second folder. The two runs
// wrote the same bytes (sha256 below, first 12 hex digits, matching each manifest's output.sha256). The scrub
// clip is the landscape output encoded for seeking (a keyframe every 15 frames, no B-frames), with its music
// bed kept as AAC for the visitor who plays it (the scroll scrubs it silent):
//   ffmpeg -i formats-landscape.mp4 -vf scale=960:540 -c:v libx264 -preset slow -crf 26 -g 15 \
//     -keyint_min 15 -sc_threshold 0 -bf 0 -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart \
//     formats-scrub-music.mp4
// The renders came out of the template with its music added: the picture is the one the stills show (they match
// the new landscape frame at 47.9 dB PSNR, the WebP's own loss), so the stills stay.
// The stills are each format's outro ("Same story. Every screen.") from the same outputs, at 10.6 s (landscape),
// 9.6 s (portrait) and 5.8 s (square): the frame the landscape render ends on, recomposed for each screen.
export const CONCEPT_EXCERPT = `{
  "global": {
    "transition": { "type": "cut" },
    "music": { "name": "lofi-chill.mp3" },
    "audio": { "musicVolume": 0.4, "automation": [
      { "at": 0, "volume": 0 },
      { "at": 1, "volume": 1 },
      { "at": "end - 1.6", "volume": 1 },
      { "at": "end", "volume": 0 }
    ] }
  },
  "sections": [
    { "name": "hook", "kinetic": [
      { "text": { "en": "One story." },
        "preset": "cascade",
        "size": { "$format": {
          "landscape": 120,
          "portrait": 150,
          "square": 130
        } } },
      { "text": {
        "en": "Three compositions, not three crops"
      } }
    ] },
    { "name": "proof", "kinetic": [
      { "text": { "en": "Before: crop" },
        "preset": "rise" },
      { "text": { "en": "After: compose" },
        "preset": "rise" },
      { "text": {
        "en": "same JSON, per-format patches" } }
    ] },
    { "name": "stat", "kinetic": [
      { "preset": "counter", "counter": {
        "to": 3, "suffix": " formats" } }
    ] },
    { "name": "outro", "kinetic": [
      { "text": {
        "en": "Same story. Every screen." } }
    ] }
  ]
}`;

export type FormatId = 'landscape' | 'portrait' | 'square';

export interface ConceptFormat {
  id: FormatId;
  ratio: string;
  size: string;
  digest: string;
  /** The still's pixels, so the frame never shifts as it loads. */
  still: { width: number; height: number };
}

export const CONCEPT_FORMATS: readonly ConceptFormat[] = [
  { id: 'landscape', ratio: '16:9', size: '1280×720', digest: 'd5d699ea72fb', still: { width: 960, height: 540 } },
  { id: 'portrait', ratio: '9:16', size: '720×1280', digest: '7b5039a33484', still: { width: 540, height: 960 } },
  { id: 'square', ratio: '1:1', size: '1080×1080', digest: '8ab30d1e6319', still: { width: 720, height: 720 } },
];

/** The landscape render as the page plays it, and its last frame, which the finished diagram shows. */
export const CONCEPT_CLIP = {
  scrub: '/videos/showcase/formats-scrub-music.mp4',
  fps: 30,
  still: (id: FormatId) => `/images/concept/formats-outro-${id}.webp`,
};

// The landscape timeline, from the sections' durations (2.4 + 4 + 2.4 + 3.6 = 12.4 s, the length of the render).
// Preset and section names are identifiers, never translated.
export const CONCEPT_SECTIONS = [
  { name: 'hook', at: 0, duration: 2.4 },
  { name: 'proof', at: 2.4, duration: 4 },
  { name: 'stat', at: 6.4, duration: 2.4 },
  { name: 'outro', at: 8.8, duration: 3.6 },
] as const;

export const CONCEPT_LENGTH = CONCEPT_SECTIONS.reduce((total, { duration }) => total + duration, 0);

export const CONCEPT_LANES: readonly { key: string; chips: readonly { at: number; label: string }[] }[] = [
  {
    key: 'kinetic',
    chips: [
      { at: 0, label: 'cascade' },
      { at: 2.4, label: 'rise' },
      { at: 6.4, label: 'counter' },
      { at: 8.8, label: 'split' },
    ],
  },
  {
    key: 'camera',
    chips: [
      { at: 0, label: 'push-in' },
      { at: 2.4, label: 'drift-left' },
      { at: 8.8, label: 'push-in' },
    ],
  },
  {
    key: 'graphics',
    chips: [
      { at: 0.6, label: 'flash' },
      { at: 2.9, label: 'underline' },
    ],
  },
];

/**
 * The music bed of global.music + global.audio: a bundled creative-kit track (lofi-chill.mp3) at 0.4, ramped by
 * global.audio.automation from silence to full over the first second and back to silence over the last 1.6 s of
 * the video (`"at": "end - 1.6"`). Ramp lengths are the template's, in seconds; the level is a share of the mix.
 */
export const CONCEPT_AUDIO = { track: 'lofi-chill', volume: 0.4, fadeIn: 1, fadeOut: 1.6 };

export const CONCEPT_CUTS = [2.4, 6.4, 8.8];
