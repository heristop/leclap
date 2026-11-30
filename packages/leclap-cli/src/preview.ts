import path from 'node:path';
import pc from 'picocolors';
import {
  PREVIEW_DEFAULTS,
  PreviewError,
  previewWindow,
  renderPreview,
  selectedFfmpeg,
  type TemplateDescriptor,
} from 'ffmpeg-video-composer';
import { PosterFailure, drawnDescriptor, type PosterContext } from './poster.js';
import { inputClash } from './render-manifest.js';
import { hint, success } from './ui.js';

// `leclap render --preview`: a looping animated WebP of the first comparison hold, cut from the finished video.
// A flag with fixed defaults (640 px, 12 fps, 4 s, 2 MB budget): no GIF, no group in the template.

export interface PreviewFlag {
  enabled: boolean;
}

const VALUE_ERROR = '--preview takes no value: the preview is always an animated WebP';

/** The `--preview` flag: absent/false = off, bare = on; a value is refused. */
export function parsePreviewFlag(raw: string | boolean | undefined): PreviewFlag {
  if (raw === undefined || raw === false || raw === 'false') return { enabled: false };

  if (raw === true || raw === '' || raw === 'true') return { enabled: true };

  throw new Error(VALUE_ERROR);
}

/** `out/a.mp4` -> `out/a.preview.webp`. */
export function previewPathFor(output: string): string {
  const { dir, name } = path.parse(output);

  return path.join(dir, `${name}.preview.webp`);
}

/** The preview failed after the video was kept: handled like a poster failure (the video stays, exit 1). */
export class PreviewFailure extends PosterFailure {
  constructor(message: string, output: string, code: string, hintText?: string) {
    super(message, output, code, hintText);
    this.name = 'PreviewFailure';
  }
}

export interface PreviewOutcome {
  path: string;
  bytes: number;
  frames: number;
  width: number;
  warnings: string[];
}

function assertPreviewIsNotInput(target: string, context: PosterContext): void {
  const clash = inputClash(target, [...(context.trustedFiles ?? []), ...Object.values(context.userVideoPaths ?? {})]);

  if (!clash) return;

  throw new Error(`--preview ${target} is also an input of this render (${clash}); choose another --output`);
}

/** Writes the preview of `output` when `--preview` is on; a failure throws a PreviewFailure naming the kept video. */
export async function writePreview(
  output: string,
  template: TemplateDescriptor,
  flag: PreviewFlag,
  context: PosterContext
): Promise<PreviewOutcome | undefined> {
  if (!flag.enabled) return undefined;

  const target = previewPathFor(output);

  try {
    assertPreviewIsNotInput(target, context);

    const window = previewWindow(drawnDescriptor(template, context), PREVIEW_DEFAULTS.seconds);
    const { path: file, ...rest } = await renderPreview(
      output,
      target,
      {
        ...window,
        width: PREVIEW_DEFAULTS.width,
        fps: PREVIEW_DEFAULTS.fps,
        budgetBytes: PREVIEW_DEFAULTS.budgetBytes,
      },
      selectedFfmpeg()
    );

    return { path: file, ...rest };
  } catch (error) {
    const known = error instanceof PreviewError ? error : undefined;
    const message = error instanceof Error ? error.message : String(error);

    throw new PreviewFailure(
      `${message}; the render was kept at ${output}`,
      output,
      known?.code ?? 'preview_failed',
      known?.hint
    );
  }
}

/** The `--json` fields of a written preview. */
export function previewJson(preview: PreviewOutcome | undefined): Record<string, unknown> {
  if (!preview) return {};

  const { path: file, bytes, frames, width, warnings } = preview;

  return { preview: { path: file, bytes, frames, width }, ...(warnings.length > 0 && { previewWarnings: warnings }) };
}

/** The preview line under the render summary, and the advisories it raised. */
export function printPreview(preview: PreviewOutcome | undefined, quiet: boolean): void {
  if (!preview || quiet) return;

  for (const warning of preview.warnings) console.log(hint(`  ${warning}`));

  console.log(success(`Preview ${pc.dim('→')} ${pc.bold(path.relative(process.cwd(), preview.path) || preview.path)}`));
}
