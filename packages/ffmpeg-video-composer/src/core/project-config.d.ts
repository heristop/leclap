import type { VideoConfig } from './descriptor-global';
import type { QcOption } from './qc/types';
import type { CursorTrack } from '../schemas/layout-cursor.schemas';

export type FieldInput = string | number | boolean | FieldInput[] | { [key: string]: FieldInput };

export type ProjectConfig = {
  buildDir?: string;
  assetsDir?: string;
  /**
   * Node only. Read-only directories a `global.fonts[].src` path may resolve in, before the assets dir: a
   * relative src is looked up in each in order, an absolute one must lie inside one of them (or the assets
   * dir). The CLI passes the template's own directory and `--fonts`; the MCP server its `--fonts-dir`.
   */
  fontDirs?: string[];
  music?: MusicConfig;
  /** Values for form fields and declared `global.fields` (coerced to each field's type). */
  fields?: Record<string, FieldInput>;
  /** Values for `{{ project.* }}` placeholders (the CLI fills them from `leclap.config.json`). */
  project?: Record<string, unknown>;
  /**
   * Node only. The FFmpeg binary compile() spawns (ffprobe: the one beside it, else PATH), ahead of
   * LECLAP_FFMPEG_PATH and detection. A binary that does not run fails the render, naming it.
   * It applies process-wide: two concurrent compile() calls with different paths are not supported, and it stays
   * in effect for the process until the next compile().
   */
  ffmpegPath?: string;
  currentLocale?: string;
  codecConfig?: CodecConfig;
  hardwareConfig?: HardwareConfig;
  audioConfig?: AudioConfig;
  videoConfig?: VideoConfig;
  userVideoPaths?: { [sectionName: string]: string };
  /**
   * Node only. Files the host vouches for by exact path (the CLI: the captures a content file names): readable
   * outside the assets, build and temp directories. Matched after resolving symlinks; never a directory.
   */
  trustedFiles?: string[];
  /**
   * Pointer tracks the host loaded, by the name a walkthrough `layout.cursor.track` gives (the CLI: the track files a
   * content file names, by their path). A track named and not given here leaves the capture without a cursor.
   */
  cursorTracks?: Record<string, CursorTrack>;
  /**
   * Cursor images the host loaded and vouches for, by the string a cursor `skin.image` gives (the CLI: a PNG or still
   * WebP the content or the project file names, read once from inside the project, checked on its bytes, and written to
   * a plain-named copy): where FFmpeg reads it, its pixel size and its type. FFmpeg reads it by that type alone (no
   * file-name pattern, the decoder pinned, frames capped at 512²). The path must also be readable (`trustedFiles`). An
   * image named and not given here, or without a PNG or WebP type, draws the built-in arrow.
   */
  cursorImages?: Record<string, { path: string; width: number; height: number; type: 'png' | 'webp' }>;
  // @internal Host plumbing, not a public option: the `--video` files whose length the host already compared with
  // their walkthrough clip (`leclap render` does, for the captures of an evidence template it could probe and
  // read). The engine does not warn `[walkthrough_source_too_short]` again for those; any other capture still warns.
  hostCheckedCaptureLengths?: readonly string[];
  // Skip descriptor validation before compiling (trusted callers only; validation is on by default).
  // Applies to the Node `compile()` path only — the browser and React Native paths always validate.
  skipValidation?: boolean;
  // Trust the template's raw `filters` (trusted local authors only). Off by default: authored filters are
  // checked against an allow-list of file-free types and options (editor/utils/filter-allow-list.ts) on
  // every path, validated or not. The render-time deny-list stays on either way.
  allowRawFilters?: boolean;
  // Named render-quality tier resolved by core/encoding.ts (default 'standard'). Encoder numbers
  // (crf/preset/bitrate) stay an app concern — templates never carry them.
  qualityTier?: 'draft' | 'standard' | 'high';
  // React Native only. The resolutions the host vouches for on this phone, in place of the device default
  // (720p, 1080p): add '4k' to render it instead of lowering it to 1080p. Declared per compile.
  supportedResolutions?: Array<'720p' | '1080p' | '4k'>;
  // Deterministic encoder profile (bit-exact muxing, fixed libx264 threads), applied to every FFmpeg
  // command of the build. Default: on; false opts out (faster local drafts).
  deterministic?: boolean;
  // Node only. Probe the finished output and report findings (duration, frames, A/V drift, pixel format,
  // colour tags, audio); `{ content: true }` also decodes it once for black/frozen/silent stretches and
  // loudness. Delivered through `CompileReporter.onQc` and the manifest. Default: off.
  qc?: QcOption;
  // Node only. Directory of the per-section render cache: a section whose FFmpeg command, input files,
  // FFmpeg build and engine version all match a previous render is copied instead of re-encoded.
  cacheDir?: string;
  // Format to render (core/formats: `formats[format]` + `$format` values); default: the own orientation.
  format?: 'landscape' | 'portrait' | 'square' | 'feed' | 'classic' | 'cinema' | 'tall';
};

export type MusicConfig = {
  name: string;
  url?: string;
};
type CodecConfig = { videoCodec?: string; audioCodec?: string };

// `maxRenderConcurrency`: max segments rendered in parallel on adapters that support it (Node/static
// child processes). Defaults to 3 (capped by segment count); set to 1 to force the serial path.
type HardwareConfig = { hwaccel?: string | null; preset?: string; maxRenderConcurrency?: number };

type AudioConfig = { sampleRate?: number; channelLayout?: string };
