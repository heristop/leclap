// Motion fields the builder has no controls for yet (kinetic typography, the section camera, animated
// graphics, word-timed subtitles, the section cues that "cue:<name>" times point at, designed-transition easing,
// global.seed, global.motion tokens, the global.theme, the global.platform delivery target, the global.fields
// input contract, global.scopes, global.poster and a section's repeat). The editor carries them through in descriptor shape, so opening a template in the builder and
// saving it never strips them. Sound effects are carried here too; the builder's sound-effects panel edits them.

import type { SectionOptions, TemplateDescriptor } from 'ffmpeg-video-composer/src/core/types.d.ts';
import type { KineticBlock } from 'ffmpeg-video-composer/src/schemas/kinetic.schemas.ts';
import type { Camera } from 'ffmpeg-video-composer/src/schemas/camera.schemas.ts';
import type { Graphic } from 'ffmpeg-video-composer/src/schemas/graphics.schemas.ts';
import type { EasingSpecInput, MotionTokens } from 'ffmpeg-video-composer/src/schemas/motion.schemas.ts';
import type { Theme } from 'ffmpeg-video-composer/src/schemas/theme.schemas.ts';
import type { Subtitles } from 'ffmpeg-video-composer/src/schemas/subtitles.schemas.ts';
import type { AutomationKeyInput, SfxCue } from 'ffmpeg-video-composer/src/schemas/audio.schemas.ts';
import type { VoicePreset } from 'ffmpeg-video-composer/src/core/audio/voice-presets.ts';
import type { SectionRole } from 'ffmpeg-video-composer/src/schemas/section-intent.schemas.ts';
import type { PlatformName } from 'ffmpeg-video-composer/src/core/platforms.ts';
import type { FieldsDeclaration } from 'ffmpeg-video-composer/src/schemas/fields.schemas.ts';
import type { Repeat } from 'ffmpeg-video-composer/src/schemas/repeat.schemas.ts';
import type { ScopesSchema } from 'ffmpeg-video-composer/src/schemas/scopes.schemas.ts';
import type { Poster } from 'ffmpeg-video-composer/src/schemas/poster.schemas.ts';
import type { z } from 'zod';

export type MotionEase = EasingSpecInput;
export type { EditorFormats } from './formats-passthrough';

/** Template meta the editor carries verbatim (creative direction, brief, purpose requirement, resolve-pass pins). */
export type EditorMeta = Pick<
  NonNullable<TemplateDescriptor['meta']>,
  'creativeDirection' | 'brief' | 'requirePurpose' | 'resolved'
>;

// Footage edits the builder has no controls for yet (blur fill tuning, crop focus, clip range, speed
// ramp, freeze frames): carried through in descriptor shape (options.*) so opening a template in the
// builder and saving it never strips them. Image sections only ever hold fill/focus.
export type FootageEdits = Pick<SectionOptions, 'fill' | 'focus' | 'clip' | 'speedRamp' | 'rampAudio' | 'freeze'>;

/** Per-section motion blocks, plus the section intent (purpose, narrative role): never rendered, carried through. */
export interface MotionBlocks {
  kinetic?: KineticBlock[];
  camera?: Camera;
  graphics?: Graphic[];
  /** Word-timed captions (cues / SRT / word timings, caption DNA, karaoke), carried verbatim. */
  subtitles?: Subtitles;
  /** Section sound effects, carried verbatim. */
  sfx?: SfxCue[];
  /** Named moments in the section ("cue:<name>" time references), carried verbatim. */
  cues?: Record<string, number>;
  /** Why the section exists (authoring metadata). */
  purpose?: string;
  /** Narrative role: hook, problem, product-intro, reveal, proof, cta, outro, bridge. */
  role?: SectionRole;
  /** One copy of the section per item of a list field, carried verbatim. */
  repeat?: Repeat;
}

/** Template-wide motion settings. */
export interface EditorMotion {
  seed?: number;
  tokens?: MotionTokens;
  /** global.theme, carried verbatim: `$color.*` / `$font.*` references elsewhere depend on it. */
  theme?: Theme;
  /** global.platform (delivery target: safe zones, duration limits, loudness), carried verbatim. */
  platform?: PlatformName;
  /** global.fields (the typed input contract its `{{ NAME }}` placeholders fill), carried verbatim. */
  fields?: FieldsDeclaration;
  /** global.scopes (named values the template reads as `{{ name.key }}`), carried verbatim. */
  scopes?: z.input<typeof ScopesSchema>;
  /** global.poster (the still drawn from the video), carried verbatim. */
  poster?: Poster;
}

function setMotionField<K extends keyof EditorMotion>(
  target: EditorMotion,
  key: K,
  value: EditorMotion[K] | undefined
): void {
  if (value !== undefined) target[key] = value;
}

/** Section audio options the builder has no controls for yet, carried verbatim (options.voice / audioAutomation). */
export interface ClipAudioPassthrough {
  voice?: VoicePreset;
  audioAutomation?: AutomationKeyInput[];
}

/** global.audio.automation / global.audio.sfx and global.sfx (as `cues`), carried verbatim. */
export interface AudioMixPassthrough {
  automation?: AutomationKeyInput[];
  sfx?: 'auto';
  cues?: SfxCue[];
}

// The blocks carried as they are, when set (`purpose` is trimmed apart).
const VERBATIM_BLOCKS = ['kinetic', 'camera', 'graphics', 'subtitles', 'sfx', 'cues', 'role', 'repeat'] as const;

export function motionBlocksOf(source: MotionBlocks): MotionBlocks {
  const verbatim = VERBATIM_BLOCKS.filter((key) => source[key]).map((key) => [key, source[key]] as const);
  const purpose = source.purpose?.trim();

  return { ...(Object.fromEntries(verbatim) as MotionBlocks), ...(purpose ? { purpose } : {}) };
}

function motionFields(global: TemplateDescriptor['global']): EditorMotion {
  const fields: EditorMotion = {};

  setMotionField(fields, 'seed', global?.seed);
  setMotionField(fields, 'tokens', global?.motion);
  setMotionField(fields, 'theme', global?.theme);
  setMotionField(fields, 'platform', global?.platform);
  setMotionField(fields, 'fields', global?.fields);
  // Not in the hand-written descriptor types (core/types.d.ts is at its import limit).
  const unlisted = global as Pick<EditorMotion, 'scopes' | 'poster'> | undefined;

  setMotionField(fields, 'scopes', unlisted?.scopes);
  setMotionField(fields, 'poster', unlisted?.poster);

  return fields;
}

/** global.seed, global.motion, global.theme, global.platform, global.fields, global.scopes and global.poster as editor state, or undefined when the template sets none. */
export function editorMotionFrom(global: TemplateDescriptor['global']): EditorMotion | undefined {
  const motion = motionFields(global);

  return Object.keys(motion).length > 0 ? motion : undefined;
}

/** The editor motion settings back as `global` fields. */
export function motionGlobalFrom(
  motion: EditorMotion | undefined
): Pick<NonNullable<TemplateDescriptor['global']>, 'seed' | 'motion' | 'theme' | 'platform' | 'fields'> &
  Pick<EditorMotion, 'scopes' | 'poster'> {
  return motion
    ? {
        ...(motion.seed === undefined ? {} : { seed: motion.seed }),
        ...(motion.tokens ? { motion: motion.tokens } : {}),
        ...(motion.theme === undefined ? {} : { theme: motion.theme }),
        ...(motion.platform ? { platform: motion.platform } : {}),
        ...(motion.fields === undefined ? {} : { fields: motion.fields }),
        ...(motion.scopes === undefined ? {} : { scopes: motion.scopes }),
        ...(motion.poster === undefined ? {} : { poster: motion.poster }),
      }
    : {};
}
