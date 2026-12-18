// Text-sugar descriptor types (title card / lower third / caption) + the reveal/exit/text-effect
// vocabulary + chroma-key live in a sibling to keep this file under the max-lines budget; re-exported
// so `@/core/types` stays the single entry point.
export type {
  RevealType,
  Reveal,
  Exit,
  TextEffect,
  TitleCard,
  LowerThird,
  ChromaKey,
  Caption,
  TimeValue,
  TimedReveal,
  TimedExit,
} from './descriptor-text';
import type { Reveal, RevealEasing, TextEffect, TitleCard, LowerThird, ChromaKey, Caption } from './descriptor-text';
import type { FontInput } from './fonts';
import type { PlatformName } from './platforms';
import type { MotionTokens } from '../schemas/motion.schemas';
import type { Theme } from '../schemas/theme.schemas';
import type { KineticBlock } from '../schemas/kinetic.schemas';
import type { SectionLayout } from '../schemas/layout.schemas';
import type { Camera } from '../schemas/camera.schemas';
import type { SectionMask } from '../schemas/mask.schemas';
import type { Graphic } from '../schemas/graphics.schemas';
// What an fx graphic lives on (frame, rect, pane, layer, kinetic text).
export type { FxTarget, FxRectTarget, FxPaneRectTarget } from '../schemas/fx.schemas';
import type { Subtitles } from '../schemas/subtitles.schemas';
import type { AutomationKeyInput, SfxCue, VoicePreset } from '../schemas/audio.schemas';
export type { AutomationKeyInput, SfxCue } from '../schemas/audio.schemas';
import type { Beats, BeatsSpec } from './timing/timeline';
import type { SectionRole } from '../schemas/section-intent.schemas';
export type { Beats, BeatsSpec } from './timing/timeline';
import type { TemplateFormats } from '../schemas/formats.schemas';
import type { EffectReference } from '../schemas/effect-reference.schema';
export type { EffectReference } from '../schemas/effect-reference.schema';
// Visual grade / motion / background-layer config also lives in a sibling for the same budget reason.
export type { ChannelAdjust, GradeConfig, MotionEffect, BackgroundLayer, Letterbox } from './descriptor-visual';
import type { GradeConfig, MotionEffect, BackgroundLayer, Letterbox, TransitionDesign } from './descriptor-visual';
export type * from './descriptor-footage';
import type {
  ClipRange,
  FitFill,
  Focus,
  FootageFit,
  Freeze,
  LookInput,
  ProbedTraits,
  SectionTakeFields,
  SpeedRamp,
  TakeBuildInfos,
  TakeOptions,
} from './descriptor-footage';
// Filtergraph primitives (input/filter/map + shape recipe) also live in a sibling for the budget;
// the public ones are re-exported, and Filter/Input/Map imported back for the section declarations below.
export type {
  ShapeSpec,
  Map,
  Filter,
  FilterGraphChain,
  FilterValues,
  MapAnimationInput,
  OverlayFit,
  OverlayFlip,
} from './filter-types';
import type { Filter, Input, Map, Translation } from './filter-types';
// Whole-video overlays (global.overlays / animations / watermark) live in a sibling for the budget too.
export type * from './descriptor-global';
import type { GlobalTextOverlay, GlobalAnimation, TemplateMeta, Watermark, VideoConfig } from './descriptor-global';

export type LogParams = Record<string, unknown>;

// The compile() progress/log/manifest sink lives in a sibling for the max-lines budget.
export type { CompileReporter } from './compile-reporter';
// The engine configuration types live in a sibling for the max-lines budget.
export type { ProjectConfig, MusicConfig, FieldInput } from './project-config';
import type { MusicConfig, FieldInput } from './project-config';

export type ProjectBuildInfos = TakeBuildInfos & {
  totalSegments: number;
  totalLength: number;
  currentLength: number;
  currentProgress: number;
  currentIncrement: number;
  durations: Record<string, number>;
  // Per project_video section: whether its source clip has an audio stream. Probed once by the
  // director; false lets the segment add a silent track so transition acrossfade always has audio.
  sourceHasAudio: Record<string, boolean>;
  // Per probed clip: its full source length, before footage edits (clip range / ramp / freeze), which
  // `durations` already account for. Optional so hand-built build infos (tests) stay valid.
  sourceDurations?: Record<string, number>;
  // Per comparison-layout section: the probed size and length of each pane's capture (null: not probed),
  // filled before any segment builds (director/comparison-probe.ts).
  // Per video / project_video section with options.redact: the probed display size of its capture
  // (director/redact-probe.ts); absent when it could not be probed.
  redactSources?: Record<string, { w: number; h: number }>;
  layoutSources?: Record<string, Array<{ w: number; h: number; duration: number | null } | null>>;
  // Per section: the presses its cursors planned with `click.sound` on, by cursor, in section seconds; recorded while
  // the section's graph is built and read by the sound-effect plan (editor/utils/sfx-plan.ts).
  clicks?: Record<string, Record<string, Array<{ at: number; volume: number }>>>;
  videoInputs: string[];
  musicInputs: string[];
  musicFilters: string[];
  fileConcatPath: string;
  musicPath: string;
  transitions: Array<
    {
      type: string;
      duration: number;
      ease?: RevealEasing;
      origin?: { x: number; y: number };
      rim?: string;
      color?: string;
    } & TransitionDesign
  >;
};

export interface TemplateDescriptor {
  meta?: TemplateMeta;
  global?: TemplateDescriptorGlobal;
  sections?: DescriptorSection[];
  /** Per-format compositions of the same story: patches applied when that orientation renders (core/formats). */
  formats?: TemplateFormats;
}

export interface TemplateDescriptorGlobal {
  variables?: Variables;
  /**
   * The typed input contract filled into `{{ name }}` placeholders (core/fields). Spelled structurally here
   * (the file's dependency budget); schemas/fields.schemas.ts holds the exact shape.
   */
  fields?: Record<string, TypedFieldSpec> | Array<TypedFieldSpec & { name: string }>;
  orientation?: string;
  /** A custom frame ratio "W:H" (integers, 1:4 to 4:1); wins over `orientation` (core/aspect.ts). */
  aspect?: string;
  /** Output short side: 720p (default, except 1080p for square) or 4k (refused for now). */
  resolution?: '720p' | '1080p' | '4k';
  /** Delivery platform id or alias (core/platforms.ts): orientation default, safe zones, loudness. */
  platform?: PlatformName;
  /** Colour emoji in drawn text: composited bundled images (default), stripped, or a validation error. */
  emoji?: 'image' | 'strip' | 'error';
  /** Root seed (uint32) for procedural effects; each element derives hash(seed, path). Default 0. */
  seed?: number;
  /** Motion tokens + energy, see schemas/motion.schemas.ts. */
  motion?: MotionTokens;
  /** Theme: a built-in name or { extends, colors, fonts, radius, motion }, see schemas/theme.schemas.ts. */
  theme?: Theme;
  /**
   * Beat grid of the whole video for "beat:n" / "bar:n" time references (core/timing/timeline.ts), or
   * `{ analyze: 'music' }`, measured from the music track by the Node compile before references resolve.
   */
  beats?: BeatsSpec;
  fps?: number;
  colorsList?: string[];
  musicEnabled?: boolean;
  transition?: SectionTransition;
  audio?: GlobalAudio;
  /** Sound effects on the whole-video timeline. */
  sfx?: SfxCue[];
  music?: MusicConfig;
  animations?: GlobalAnimation[];
  overlays?: GlobalTextOverlay[];
  watermark?: Watermark;
  look?: LookInput;
  grade?: GradeConfig;
  allowedMusic?: string[];
  allowUploadMusic?: boolean;
  allowedBackgrounds?: string[];
  allowUploadBackground?: boolean;
}

interface SectionTransition extends TransitionDesign {
  type: string;
  duration?: number;
  /** Curve of a designed transition. */
  ease?: RevealEasing;
  /** Iris only: where the circle opens from, in frame fractions. */
  origin?: { x: number; y: number };
  /** Iris only: a #RRGGBB outline on the opening circle's edge. */
  rim?: string;
  /** Drip only: the paint colour. */
  color?: string;
}

interface DuckingConfig {
  threshold?: number;
  ratio?: number;
  attack?: number;
  release?: number;
}

interface GlobalAudio {
  sourceVolume?: number;
  musicVolume?: number;
  normalize?: 'loudnorm' | 'dynaudnorm';
  ducking?: boolean | DuckingConfig;
  musicFade?: number;
  /** Music-bed volume automation on the whole-video timeline (core/audio/automation.ts). */
  automation?: AutomationKeyInput[];
  /** 'auto' places sound effects from the motion (core/audio/auto-sfx.ts). */
  sfx?: 'auto';
}

interface TypedFieldSpec {
  type: 'text' | 'color' | 'url' | 'media' | 'number' | 'enum' | 'time' | 'list' | 'object' | 'section';
  default?: string | number | unknown[] | Record<string, unknown>;
  required?: boolean;
  maxLength?: number;
  min?: number;
  max?: number;
  options?: string[];
  label?: Record<string, string>;
  description?: string;
  items?: TypedFieldSpec;
  properties?: Record<string, TypedFieldSpec>;
  minItems?: number;
  maxItems?: number;
}

/** A value a host gives a field: text, a number, a flag, or a list / object of them (list and object fields). */

export interface Variables {
  [key: string]: string | string[];
}

type DescriptorSection = Section | PartialSection;

export interface Section extends SectionTakeFields {
  effect?: EffectReference;
  name: string;
  type: string;
  options?: SectionOptions;
  inputs?: Input[];
  maps?: Map[];
  filters?: Filter[];
  title?: Translation;
  description?: Translation;
  transition?: SectionTransition;
  caption?: Caption;
  titleCard?: TitleCard;
  lowerThird?: LowerThird;
  kinetic?: KineticBlock[];
  camera?: Camera;
  graphics?: Graphic[];
  /** Named moments in seconds from the section start, referenced as "cue:<name>" in time fields. */
  cues?: Record<string, number>;
  /** Word-timed captions (cues, SRT or word timings) drawn in a caption DNA with optional karaoke. */
  subtitles?: Subtitles;
  /** Sound effects placed in this section (section time). */
  sfx?: SfxCue[];
  look?: LookInput;
  grade?: GradeConfig;
  letterbox?: Letterbox;
  motion?: MotionEffect[];
  chromaKey?: ChromaKey;
  /** Split screen / before-after wipe (schemas/layout.schemas.ts). */
  layout?: SectionLayout;
  /** Why the section exists; authoring metadata, never rendered. */
  purpose?: string;
  /** Narrative role (hook, problem, product-intro, reveal, proof, cta, outro, bridge); never rendered. */
  role?: SectionRole;
}

/** A partial variable, as `PartialValue` of partial-variables.ts (spelled here: this file is at its import limit). */
type PartialVariable = string | number | boolean | null | PartialVariable[] | { [key: string]: PartialVariable };

export interface PartialSection {
  type: 'partial';
  name?: string;
  options?: SectionOptions;
  inputs?: Input[];
  maps?: Map[];
  filters?: Filter[];
  title?: Translation;
  description?: Translation;
  transition?: SectionTransition;
  caption?: Caption;
  look?: LookInput;
  grade?: GradeConfig;
  motion?: MotionEffect[];
  ref?: string;
  prefix?: string;
  sections?: unknown[];
  variables?: Record<string, PartialVariable>;
  /** One of the partial's `variants`, laid over its defaults under `variables`. */
  variant?: string;
  /** Total seconds for this use; only the hold between the partial envelope IN and OUT stretches. */
  duration?: number;
  /** Snap a partial sync point onto a beat/cue by resizing the section before the ref. */
  align?: { sync: string; to: number | string };
}

interface AudioFade {
  duration: number;
  curve?: string;
}

export interface SectionOptions extends TakeOptions {
  /** video / project_video: capture rects pixelated before any fit or scale (editor/presets/redact-chain.ts). */
  redact?: Array<{ x: number; y: number; w: number; h: number }>;
  /** Redaction block size in capture pixels (default 16). */
  redactBlock?: number;
  upperCase?: boolean;
  lowerCase?: boolean;
  useVideoSection?: string;
  /**
   * Seconds. A template may author `{ beats }` / `{ bars }` (schemas/time.schemas.ts BeatDuration); the
   * time-reference pass turns it into seconds before anything is lowered (core/timing/durations.ts).
   */
  duration?: number;
  musicVolume?: number;
  audioFade?: { in?: AudioFade; out?: AudioFade };
  audioEffect?:
    | 'echo'
    | 'telephone'
    | 'muffled'
    | 'megaphone'
    | 'radio'
    | 'chipmunk'
    | 'deep'
    | 'room'
    | 'hall'
    | 'cathedral'
    | 'stadium'
    | 'vinyl'
    | 'bass-boost'
    | 'treble-boost';
  /** Voice clean-up preset for the clip's own sound (video / project_video). */
  voice?: VoicePreset;
  /** Volume automation of the clip's own sound (section time). */
  audioAutomation?: AutomationKeyInput[];
  fields?: Field[];
  speed?: number;
  muteSection?: boolean;
  countdown?: boolean;
  countdownDuration?: number;
  videoUrl?: string;
  logoUrl?: string;
  backgroundUrl?: string;
  pictureUrl?: string;
  backgroundColor?: string;
  forceAspectRatio?: boolean;
  forceOriginalAspectRatio?: boolean;
  // Reframing (schemas/footage.schemas.ts): fit overrides the two aspect flags above.
  fit?: FootageFit;
  fill?: FitFill;
  focus?: Focus;
  // video / project_video footage edits: source in/out points, speed ramp, freeze frames.
  clip?: ClipRange;
  speedRamp?: SpeedRamp;
  rampAudio?: 'stretch' | 'mute';
  freeze?: Freeze[];
  // video / project_video mask (editor/presets/section-mask.ts, MapManager.addSectionMatte).
  mask?: SectionMask;
  // color_background extension
  layers?: BackgroundLayer[];
  // project_video extension
  framingGuide?: FramingGuideConfig;
  captureMode?: string;
  allowedCaptureModes?: string[];
}

export interface FramingGuideConfig {
  type: 'silhouette';
  position: 'left' | 'center' | 'right';
  opacity?: number;
  style?: 'bust' | 'outline';
}

interface Field {
  name: string;
  /** Required unless the field binds a non-text `global.fields` entry (the validator checks it). */
  maxLength?: number;
  label: Translation;
}

export type FFMpegInfos = ProbedTraits & {
  duration: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  sampleRate: number | null;
};
