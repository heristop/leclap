// Recorded-footage descriptor types: look strength, silence trimming, explicit keep ranges, B-roll
// cutaways and the probed source traits. Split out of `types.d.ts` for its max-lines budget and
// re-exported from there, with the footage editing option types (type-only, from the schemas) and the
// media bookkeeping types. Nothing here imports types.d.ts, so the module graph stays acyclic.
import type { RetroLookOptions } from '../schemas/retro-look.schemas';

export type { ClipRange, FitFill, Focus, FootageFit, Freeze, SpeedRamp } from '../schemas/footage.schemas';

/**
 * A look preset by name, `{ preset, strength }` to blend a LUT look toward the untouched footage, or
 * `{ preset, strength, options }` to tune a retro look (schemas/retro-look.schemas.ts).
 */
export type LookInput = string | { preset: string; strength?: number; options?: RetroLookOptions };

/** Silence trimming for a recorded clip: cut leading/trailing silence and long pauses (Node analysis). */
export interface TrimSilence {
  /** Trim leading/trailing silence (default true). */
  edges?: boolean;
  /** Also cut pauses inside the take; `{}` enables it with the defaults. */
  gaps?: { minSilence?: number; margin?: number; threshold?: number };
  /** Join the pieces with a 10 ms audio crossfade (always so once hesitations are cut). */
  crossfade?: boolean;
  /** Blend the picture for 0.1 s at the joins that would jump (default false). */
  dissolve?: boolean;
  /** Also cut the spoken hesitations ("euh", "um"): found by Whisper, cut where the audio says (opt-in). */
  fillers?: { language?: string; model?: 'tiny' | 'base' | 'small'; words?: string[]; margin?: number };
}

/** One kept window `[from, to]` of the source clip, in source seconds. */
export type KeepRange = [number, number];

export interface Cutaway {
  url: string;
  /** Section time (seconds or a time reference) the cutaway starts at. */
  at: number | string;
  duration: number;
  /** Source time of the cutaway clip to start from (default 0). */
  from?: number;
  /** a = keep the main audio (default), b = the cutaway's audio, mix = both. */
  audio?: 'a' | 'b' | 'mix';
  fit?: 'cover' | 'contain';
}

/** Colour/timing traits read off a probed video stream (core/footage/media-traits.ts). */
export interface MediaTraits {
  hdr: 'pq' | 'hlg' | 'dolby-vision' | null;
  colorPrimaries: string | null;
  colorTransfer: string | null;
  bitDepth: number | null;
  vfr: boolean;
  /** Display rotation FFmpeg's autorotation applies, normalised to 0/90/180/270. */
  rotation: number;
}

/** What the director resolved for one section's footage before it renders (director/footage-plan.ts). */
export interface SectionFootage {
  /** Source windows kept (explicit options.keep, or computed by trimSilence), in source seconds. */
  keep?: KeepRange[];
  /** Tone-map an HDR source to SDR in the section graph. */
  tonemap?: boolean;
  traits?: MediaTraits;
  /** False when the probed source has no audio stream. */
  hasAudio?: boolean;
  /** Seconds the picture starts after the file does (see ProbedTraits). */
  pictureStart?: number;
  /** Seconds faded out/in around each internal join of `keep` (spoken-hesitation cuts), so a cut never clicks. */
  joinFade?: number;
  /** Frames of the picture blended at each internal join of `keep`, 0 for a hard cut (trimSilence.dissolve). */
  dissolve?: number[];
}

/** Take-editing options of video / project_video sections (merged into SectionOptions). */
export interface TakeOptions {
  /** true trims both edges and internal pauses with the default settings. */
  trimSilence?: true | TrimSilence;
  keep?: KeepRange[];
}

/** Section-level take fields (merged into Section). */
export interface SectionTakeFields {
  /** B-roll clips overlaid on a video/project_video section's footage for a window. */
  cutaways?: Cutaway[];
}

/** Build infos the take plan fills (merged into ProjectBuildInfos). */
export interface TakeBuildInfos {
  /** Per video/project_video section: the take plan resolved at probe time (director/footage-plan.ts). */
  footage?: Record<string, SectionFootage>;
}

/** Probe traits an adapter may add to FFMpegInfos. */
export interface ProbedTraits {
  /** Colour/timing traits of the video stream, when the adapter reports them. */
  traits?: MediaTraits;
  /** Coded size of the video stream, before the display rotation in `traits.rotation`. */
  width?: number;
  height?: number;
  /** Frames per second: the stream's rate, or its average for a variable-frame-rate clip. */
  frameRate?: number;
  /** The stream's DURATION tag in seconds: set for WebM/MKV recordings whose stream carries no `duration`. */
  tagDuration?: number;
  /** Seconds the picture starts after the file does, when its sound comes first. `duration` does not count them. */
  pictureStart?: number;
}

export type Media = {
  name: string;
  url?: string;
  path?: string;
  extension?: string;
};

export type TemplateAssets = {
  fonts: Record<string, string>;
  musics: Record<string, string>;
  inputs: string[];
};
