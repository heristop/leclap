// The output frame the builders choose: one of the seven named formats (global.orientation) and the export
// resolution (global.resolution). `EditorState.orientation` stays one of the three base formats (landscape,
// portrait, square): it is the geometry the editor, the camera and the placeholder clips are written for.
// `format` names the frame itself when it is one of the four others, and falls back to the base through the
// engine's own table. Pure: shared by the web and Expo builders.
import {
  BASE_FORMATS,
  FORMAT_RATIOS,
  baseFormatOf,
  aspectOrientation,
  parseAspect,
  ratioOf,
  FORMAT_FALLBACK,
  NAMED_FORMATS,
  isBaseFormat,
  isNamedFormat,
  type AspectCode,
  type NamedFormat,
} from 'ffmpeg-video-composer/src/core/aspect.ts';
import { authoredOrientation } from 'ffmpeg-video-composer/src/core/platforms.ts';
import {
  RESOLUTIONS,
  authoredFrame,
  frameMap,
  resolutionScale,
  defaultResolution,
  supportedResolutions,
  type Resolution,
  type ResolutionPlatform,
} from 'ffmpeg-video-composer/src/core/resolution.ts';
import type { TemplateDescriptor } from 'ffmpeg-video-composer/src/core/types.d.ts';
import type { EditableTemplate, EditorState, Orientation } from './model';

export type FrameFormat = NamedFormat;
export type ExtraFormat = Exclude<NamedFormat, Orientation>;
export type ResolutionChoice = Resolution;

/** The frame every geometry consumer measures against: a named format, or a custom ratio as "W:H". */
export type FrameKey = FrameFormat | `${number}:${number}`;

/** Every format a builder offers, the three base ones first. */
export const FORMAT_CHOICES: readonly FrameFormat[] = [
  ...BASE_FORMATS,
  ...NAMED_FORMATS.filter((name) => !isBaseFormat(name)),
];

/** The frame the editor shows and exports: the extra format when set, else the base orientation. */
export function formatOf(state: Pick<EditorState, 'orientation' | 'format'>): FrameFormat {
  return state.format ?? state.orientation;
}

/** The state with `format` chosen: base geometry from the engine's fallback table, a custom aspect dropped. */
export function withFormat(state: EditorState, format: FrameFormat): EditorState {
  const next: EditorState = { ...state };

  delete next.aspect;
  delete next.format;
  delete next.authoredBase;

  return {
    ...next,
    orientation: FORMAT_FALLBACK[format],
    ...(isBaseFormat(format) ? {} : { format }),
  };
}

/** `withFormat` as a patch for the builders' `onPatch`: the new base geometry and format, with a custom aspect cleared. */
export function formatPatch(state: EditorState, format: FrameFormat): Partial<EditorState> {
  const next = withFormat(state, format);

  return { orientation: next.orientation, format: next.format, aspect: undefined, authoredBase: undefined };
}

/** The resolution the template exports at: the chosen one, else what the engine renders when it is omitted. */
export function resolutionOf(state: Pick<EditorState, 'orientation' | 'format' | 'resolution'>): ResolutionChoice {
  return state.resolution ?? defaultResolution(frameKeyOf(state));
}

/** The resolutions a host renders; 4k is refused in the browser and on device, so it is not offered there. */
export function selectableResolutions(host: Exclude<ResolutionPlatform, 'node'>): readonly ResolutionChoice[] {
  return RESOLUTIONS.filter((resolution) => supportedResolutions(host).includes(resolution));
}

/** The frame fields of a loaded descriptor: its extra format, resolution and custom aspect. */
export function frameFieldsFrom(global: TemplateDescriptor['global']): Partial<EditorState> {
  const resolution = global?.resolution ? { resolution: global.resolution } : {};

  if (global?.aspect === undefined) {
    const format = global?.orientation;

    return { ...(isNamedFormat(format) && !isBaseFormat(format) ? { format } : {}), ...resolution };
  }

  // Beside a custom aspect, `orientation` is the frame the pixels are authored in, not the output: kept as is.
  return { ...(global.orientation ? { authoredBase: global.orientation } : {}), ...resolution, aspect: global.aspect };
}

// The `orientation` to emit: the format itself, or, beside a custom aspect, only the authored one an import carried.
function orientationFrom(state: EditorState): { orientation?: string } {
  if (!state.aspect) return { orientation: formatOf(state) };

  return state.authoredBase ? { orientation: state.authoredBase } : {};
}

/**
 * The `global` frame fields to emit for an editor state. A custom aspect is emitted WITHOUT `orientation` unless
 * the template was imported with one (`authoredBase`): the engine authors a template in `global.orientation`
 * first, so a base orientation the builder invented beside the aspect would author in that frame and letterbox it.
 */
export function frameGlobalFrom(
  state: EditorState
): Pick<NonNullable<TemplateDescriptor['global']>, 'orientation' | 'resolution' | 'aspect'> {
  return {
    ...orientationFrom(state),
    ...(state.resolution ? { resolution: state.resolution } : {}),
    ...(state.aspect ? { aspect: state.aspect } : {}),
  };
}

/**
 * The base geometry (landscape, portrait, square) any consumer of `global.orientation` works in: a named format
 * through the engine's fallback table (feed and tall are portrait, classic and cinema landscape), a custom
 * "W:H" by the nearest base, and `fallback` when the value is absent. The one helper recorders, previews and
 * cards share, so a new format is understood everywhere at once.
 */
export function baseOrientationFor(value: string | undefined, fallback: Orientation = 'landscape'): Orientation {
  return value === undefined ? fallback : baseFormatOf(value);
}

/** The base geometry of a descriptor's `global`: a custom aspect wins over `orientation`, as it does in the engine. */
export function baseOrientationOfGlobal(
  global: TemplateDescriptor['global'],
  fallback: Orientation = 'landscape'
): Orientation {
  const custom = global?.aspect === undefined ? undefined : aspectOrientation(global.aspect);

  const key: unknown = custom ?? global?.orientation;
  const known = typeof key === 'string' && (isNamedFormat(key) || 'ratio' in parseAspect(key));

  return known ? baseOrientationFor(key, fallback) : fallback;
}

/** The named format an orientation value stands for (landscape for anything else). */
export function frameFormatFor(value: string | undefined): FrameFormat {
  return isNamedFormat(value) ? value : 'landscape';
}

/** "4:5": the ratio a named format is drawn at, for labels. */
export function formatRatioLabel(format: FrameKey): string {
  if (!isNamedFormat(format)) return format;

  const [width, height] = FORMAT_RATIOS[format];

  return `${width}:${height}`;
}

/** The frame key of a descriptor's `global`: a custom aspect (reduced, or its named format) wins over `orientation`. */
export function frameKeyOfGlobal(global: TemplateDescriptor['global']): FrameKey {
  const custom = global?.aspect === undefined ? undefined : aspectOrientation(global.aspect);

  return (custom ?? frameFormatFor(global?.orientation)) as FrameKey;
}

/** The base geometry of a loaded template: its descriptor's own format wins over the orientation the caller derived. */
export function baseOrientationOf(template: EditableTemplate): Orientation {
  return baseOrientationOfGlobal(template.descriptor.global, template.orientation);
}

/**
 * The frame the editor draws and measures against: a custom `global.aspect` as its reduced "W:H" (or the named
 * format that ratio is), else the chosen format. The engine's `global.aspect` wins over `orientation`, so does this.
 */
export function frameKeyOf(state: Pick<EditorState, 'orientation' | 'format' | 'aspect'>): FrameKey {
  const custom = state.aspect === undefined ? undefined : aspectOrientation(state.aspect);

  return (custom ?? formatOf(state)) as FrameKey;
}

/** The frame a template's pixels are written for, from the engine's own computation (no table kept here). */
export function frameSizeOf(key: FrameKey): { w: number; h: number } {
  const [w, h] = authoredFrame(key);

  return { w, h };
}

/** The engine's own verdict on a typed W and H: undefined when `global.aspect` would accept them. */
export function aspectInputError(width: string, height: string): { code: AspectCode; message: string } | undefined {
  const parsed = parseAspect(`${width.trim()}:${height.trim()}`);

  return 'ratio' in parsed ? undefined : { code: parsed.code, message: parsed.message };
}

/** The W and H the custom fields start from: the saved aspect, else the current frame's ratio. */
export function aspectPartsOf(state: Pick<EditorState, 'orientation' | 'format' | 'aspect'>): [string, string] {
  const saved = state.aspect?.split(':');

  if (saved?.length === 2) return [saved[0].trim(), saved[1].trim()];

  const { width, height } = ratioOf(formatOf(state));

  return [String(width), String(height)];
}

/** The state patch for a valid custom ratio: saved reduced ("6:2" is "3:1"), geometry from the nearest base format. */
export function aspectPatch(width: string, height: string): Partial<EditorState> {
  const parsed = parseAspect(`${width.trim()}:${height.trim()}`);
  const aspect = 'ratio' in parsed ? `${String(parsed.ratio.width)}:${String(parsed.ratio.height)}` : '';

  return { aspect, format: undefined, authoredBase: undefined, orientation: baseFormatOf(aspectOrientation(aspect)) };
}

/**
 * The frame the template's PIXELS are written in, from the engine's own `authoredOrientation`: what drags, drops,
 * sugar, overlay geometry and font scale measure against. It is the output frame (`frameKeyOf`) unless the
 * template was imported with an explicit orientation beside its aspect, which the engine letterboxes.
 */
export function authoredKeyOf(state: EditorState): FrameKey {
  const global = { ...frameGlobalFrom(state), platform: state.motion?.platform };

  return (authoredOrientation(global) ?? frameKeyOf(state)) as FrameKey;
}

/** Where the authored frame sits inside the output frame, as fractions of it (the engine's own fit, centred). */
export function authoredBoxOf(
  output: FrameKey,
  authored: FrameKey
): { left: number; top: number; width: number; height: number } {
  const { factor, dx, dy } = frameMap(output, undefined, authored);
  const [outputWidth, outputHeight] = resolutionScale(output).split(':').map(Number);
  const [authoredWidth, authoredHeight] = authoredFrame(authored);

  return {
    left: dx / outputWidth,
    top: dy / outputHeight,
    width: (authoredWidth * factor) / outputWidth,
    height: (authoredHeight * factor) / outputHeight,
  };
}
