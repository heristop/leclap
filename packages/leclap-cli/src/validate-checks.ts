// The checks `leclap validate` adds to the schema validation, each against what a render would read: the files the
// content binds, the captures, the fonts, the label fit, the glyphs and the motion advisories.

import {
  expandSectionsSafe,
  nodeGlyphWarnings,
  nodeLabelFit,
  templateFontErrors,
  type FieldInput,
  type TemplateDescriptor,
  type TemplateValidator,
} from 'ffmpeg-video-composer';
import { contentBase } from './content-file.js';
import { motionFindings, toAdvisory } from './render-fit.js';
import { acceptedBackdrop, mediaRefusals } from './bound-media.js';
import { cursorSizeFindings, cursorTrackRefusals } from './cursor-tracks.js';
import { cursorImageRefusals } from './cursor-images.js';
import { musicBedRefusals } from './music-bed.js';
import { backdropChecks } from './backdrop.js';
import { templateCaptureChecks } from './capture-size.js';
import { engineCaptureProbe } from './capture-probe.js';
import { projectRoot } from './project-file.js';
import type { ValidationResult } from './validate-result.js';

// The files the --content values name in `media` fields, checked as render would before binding them (R19).
export async function attachMediaErrors(
  result: ValidationResult,
  data: unknown,
  inputs: RenderInputs,
  files: { config?: string; content?: string }
): Promise<ValidationResult> {
  const { fields } = inputs;

  if (fields === undefined) return result;

  const root = projectRoot(process.cwd(), files.config);
  const base = contentBase(files.content, process.cwd());
  const refusals = [
    ...(await mediaRefusals(data as TemplateDescriptor, fields, root, base)),
    ...(await cursorTrackRefusals(fields, root, base, inputs.project)),
    ...(await cursorImageRefusals(fields, root, base, inputs.project)),
    ...(await musicBedRefusals(fields, root, base, inputs.project)),
  ];

  if (refusals.length > 0) return { ...result, success: false, errors: [...(result.errors ?? []), ...refusals] };

  const mismatches = await cursorSizeFindings(fields, root, base, engineCaptureProbe, inputs.project);
  const checked =
    mismatches.length === 0
      ? result
      : {
          ...result,
          success: false,
          errors: [...(result.errors ?? []), ...mismatches.map((error) => ({ ...error, kind: 'judgement' as const }))],
        };

  return attachCaptureFindings(checked, data, inputs);
}

// The captures against the size of their viewport: a size that is not its viewport's, or a redact rect not
// fully inside the capture, is an error, any other rect past it an advisory (the same findings a render makes before it compiles).
async function attachCaptureFindings(
  result: ValidationResult,
  data: unknown,
  inputs: RenderInputs
): Promise<ValidationResult> {
  const found = await templateCaptureChecks(data, inputs, engineCaptureProbe);
  const warnings = [...(result.warnings ?? []), ...found.warnings.map(toAdvisory)];

  return {
    ...result,
    ...(found.errors.length > 0 && {
      success: false,
      errors: [...(result.errors ?? []), ...found.errors.map((error) => ({ ...error, kind: 'judgement' as const }))],
    }),
    ...(warnings.length > 0 && { warnings }),
  };
}

// Where a render looks for files: the assets dir, and the font dirs before it.
export interface AssetDirs {
  assetsDir: string;
  fontDirs: string[];
}

// What a render of the template would be given: the `--content` values and the project file's values.
export interface RenderInputs {
  fields?: Record<string, FieldInput>;
  project?: Record<string, unknown>;
}

// The comparison pane labels and chips, measured in the font a render draws them with: one that does not fit
// its pill or pane fails validation (label_overflow); a font that cannot be loaded is a warning (label_unmeasured).
export async function attachLabelFit(
  result: ValidationResult,
  data: unknown,
  inputs: RenderInputs,
  dirs: AssetDirs
): Promise<ValidationResult> {
  const fit = await nodeLabelFit(data, { ...inputs, ...dirs });
  const warnings = [...(result.warnings ?? []), ...fit.warnings];

  return {
    ...result,
    ...(fit.errors.length > 0 && { success: false, errors: [...(result.errors ?? []), ...fit.errors] }),
    ...(warnings.length > 0 && { warnings }),
  };
}

// The picture behind an evidence video: a file a render would refuse fails validation, text that does not read on it is
// advised. Only once everything before it passed: a file the media checks refused is never decoded.
export async function attachBackdropFindings(
  result: ValidationResult,
  data: unknown,
  inputs: RenderInputs,
  dirs: AssetDirs
): Promise<ValidationResult> {
  if (!result.success) return result;

  const place = { assetsDir: dirs.assetsDir, accepted: acceptedBackdrop(inputs.fields) };
  const found = await backdropChecks(data, inputs, place);
  const warnings = [...(result.warnings ?? []), ...found.warnings.map(toAdvisory)];

  return {
    ...result,
    ...(found.errors.length > 0 && { success: false, errors: [...(result.errors ?? []), ...found.errors] }),
    ...(warnings.length > 0 && { warnings }),
  };
}

// The descriptor whose `global` a render reads: a merged scope (`"fonts": "{{ evidence.fonts }}"`) filled from the
// project file and the content. The raw template when it does not expand (its errors are reported elsewhere).
export function asRendered(data: unknown, inputs: RenderInputs): unknown {
  const expansion = expandSectionsSafe(data, inputs.fields, { project: inputs.project });

  return expansion.ok ? expansion.data : data;
}

// A character the font chosen for an html layer has no glyph for draws as a box: glyph_missing, advisory (the
// comparison labels report theirs through the label fit).
export async function attachGlyphWarnings(
  result: ValidationResult,
  data: unknown,
  inputs: RenderInputs,
  dirs: AssetDirs
): Promise<ValidationResult> {
  const gaps = await nodeGlyphWarnings(data, { ...inputs, ...dirs });

  return gaps.length === 0 ? result : { ...result, warnings: [...(result.warnings ?? []), ...gaps] };
}

// The files global.fonts declares, opened where a `leclap render` of this template would read them (the
// template's directory, --fonts, then the assets dir): a missing, unreadable or non-font file fails validation.
export async function attachFontErrors(
  result: ValidationResult,
  data: unknown,
  dirs: AssetDirs
): Promise<ValidationResult> {
  const errors = await templateFontErrors(data, dirs);

  return errors.length === 0 ? result : { ...result, success: false, errors: [...(result.errors ?? []), ...errors] };
}

// Render-free and synchronous; only for a parsed descriptor (a schema failure has nothing to time).
// Absent, not empty, when there is nothing to say — the same zero-token rule as geometry.
// `inputs`: the --content values, so a field the content fills is not reported missing, and the project file's.
export function attachMotionWarnings(
  validator: TemplateValidator,
  data: unknown,
  result: ValidationResult,
  inputs: RenderInputs
): ValidationResult {
  if (!result.success) {
    return result;
  }

  // validateTemplate already reported the comparison findings with the content's values: one line each.
  const motionWarnings = motionFindings(validator, data, inputs, result.warnings ?? []);

  return motionWarnings.length > 0 ? { ...result, motionWarnings } : result;
}
