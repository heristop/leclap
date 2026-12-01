// The output frame the builders choose: one of the seven named formats (global.orientation) and the export
// resolution (global.resolution). `EditorState.orientation` stays one of the three base formats (landscape,
// portrait, square): it is the geometry the editor, the camera and the placeholder clips are written for.
// `format` names the frame itself when it is one of the four others, and falls back to the base through the
// engine's own table. Pure: shared by the web and Expo builders.
import {
  BASE_FORMATS,
  FORMAT_RATIOS,
  baseFormatOf,
  FORMAT_FALLBACK,
  NAMED_FORMATS,
  isBaseFormat,
  isNamedFormat,
  type NamedFormat,
} from 'ffmpeg-video-composer/src/core/aspect.ts';
import {
  RESOLUTIONS,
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

  return {
    ...next,
    orientation: FORMAT_FALLBACK[format],
    ...(isBaseFormat(format) ? {} : { format }),
  };
}

/** `withFormat` as a patch for the builders' `onPatch`: the new base geometry and format, with a custom aspect cleared. */
export function formatPatch(state: EditorState, format: FrameFormat): Partial<EditorState> {
  const next = withFormat(state, format);

  return { orientation: next.orientation, format: next.format, aspect: undefined };
}

/** The resolution the template exports at: the chosen one, else what the engine renders when it is omitted. */
export function resolutionOf(state: Pick<EditorState, 'orientation' | 'format' | 'resolution'>): ResolutionChoice {
  return state.resolution ?? defaultResolution(formatOf(state));
}

/** The resolutions a host renders; 4k is refused in the browser and on device, so it is not offered there. */
export function selectableResolutions(host: Exclude<ResolutionPlatform, 'node'>): readonly ResolutionChoice[] {
  return RESOLUTIONS.filter((resolution) => supportedResolutions(host).includes(resolution));
}

/** The frame fields of a loaded descriptor: its extra format, resolution and custom aspect. */
export function frameFieldsFrom(global: TemplateDescriptor['global']): Partial<EditorState> {
  const format = global?.orientation;

  return {
    ...(isNamedFormat(format) && !isBaseFormat(format) ? { format } : {}),
    ...(global?.resolution ? { resolution: global.resolution } : {}),
    ...(global?.aspect ? { aspect: global.aspect } : {}),
  };
}

/** The `global` frame fields to emit for an editor state. */
export function frameGlobalFrom(
  state: EditorState
): Pick<NonNullable<TemplateDescriptor['global']>, 'orientation' | 'resolution' | 'aspect'> {
  return {
    orientation: formatOf(state),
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

/** The named format an orientation value stands for (landscape for anything else). */
export function frameFormatFor(value: string | undefined): FrameFormat {
  return isNamedFormat(value) ? value : 'landscape';
}

/** "4:5": the ratio a named format is drawn at, for labels. */
export function formatRatioLabel(format: FrameFormat): string {
  const [width, height] = FORMAT_RATIOS[format];

  return `${width}:${height}`;
}

/** The base geometry of a loaded template: its descriptor's own format wins over the orientation the caller derived. */
export function baseOrientationOf(template: EditableTemplate): Orientation {
  return baseOrientationFor(template.descriptor.global?.orientation, template.orientation);
}
