import path from 'node:path';
import type { ProjectConfig, RenderManifest, TemplateDescriptor } from 'ffmpeg-video-composer';
import { OutputTooLarge, maxSizeFailure, outputSizeAdvisory, sizeFailureJson } from './output-size.js';
import { declaresViewports } from './evidence-template.js';
import { prBlockInputFrom, printPrBlock, writePrBlock, type PrBlockInput } from './pr-block.js';
import { posterFailureJson, posterJson, printPoster, settlePoster, writePoster } from './poster.js';
import { previewJson, printPreview, writePreview } from './preview.js';
import { announceLate } from './render-fit.js';
import { safeSize } from './render-format.js';
import { writeManifest } from './render-manifest.js';
import type { RenderOptions } from './render-options.js';

// What a render adds beside its video once it is written: the size check, the poster, the manifest digest and the
// description block, and how each is reported (`--json`, the terminal, a failure).

/** The description block's values, read before the compile so a missing ticket costs no render; none without `--pr-block`. */
export function prBlockFor(opts: RenderOptions, config: ProjectConfig): PrBlockInput | undefined {
  // A pass starts without the previous pass's block (a --watch run shares the outcome).
  opts.prBlockOutcome.current = undefined;

  return opts.prBlock ? prBlockInputFrom(opts.prBlock, config.fields) : undefined;
}

// The size of the written output: past --max-size the run fails and the video stays; an evidence video over the
// attachment limit is an advisory, printed once per run and carried by --json.
function checkOutputSize(output: string, template: unknown, opts: RenderOptions): void {
  const bytes = safeSize(output);
  const shown = path.relative(process.cwd(), output) || output;
  const failure = opts.maxBytes === undefined ? null : maxSizeFailure(bytes, shown, opts.maxBytes);

  if (failure) throw new OutputTooLarge(failure, bytes);

  const advisory = outputSizeAdvisory({ bytes, output: shown, evidence: declaresViewports(template) });

  if (!advisory) return;

  opts.advisories = [...(opts.advisories ?? []), advisory];
  announceLate(advisory, opts.advisoryMemory);
}

export interface SettledOutput {
  output: string;
  template: unknown;
  opts: RenderOptions;
  projectConfig: ProjectConfig;
  manifest?: RenderManifest;
  prBlock?: PrBlockInput;
}

/** The checks and files after the video is written; a failed poster keeps the video, as does an oversize one. */
export async function settleOutput(settled: SettledOutput): Promise<void> {
  const { output, template, opts, projectConfig, manifest, prBlock } = settled;

  checkOutputSize(output, template, opts);

  // The poster is written before the manifest so the manifest can carry its digest.
  opts.posterOutcome.current = await settlePoster(
    () => writePoster(output, template as TemplateDescriptor, opts.poster, projectConfig),
    manifest,
    (written) => writeManifest(output, written)
  );

  opts.previewOutcome.current = undefined;
  opts.previewOutcome.current = await writePreview(output, template as TemplateDescriptor, opts.preview, projectConfig);

  // The preview line joins the block only when a preview was written.
  if (prBlock) {
    opts.prBlockOutcome.current = await writePrBlock(output, {
      ...prBlock,
      preview: Boolean(opts.previewOutcome.current),
    });
  }
}

/** The `--json` fields of the files a render wrote. */
export function sidecarJson(opts: RenderOptions): Record<string, unknown> {
  return {
    ...posterJson(opts.posterOutcome.current),
    ...previewJson(opts.previewOutcome.current),
    ...(opts.prBlockOutcome.current && { prBlock: opts.prBlockOutcome.current }),
  };
}

/** The `--json` fields a failed render adds to `{ ok: false, error }`. */
export function failureJson(error: unknown): Record<string, unknown> {
  return { ...posterFailureJson(error), ...sizeFailureJson(error) };
}

/** The lines under the render summary for each file written. */
export function printSidecars(opts: RenderOptions): void {
  printPoster(opts.posterOutcome.current, opts.quiet);
  printPreview(opts.previewOutcome.current, opts.quiet);
  printPrBlock(opts.prBlockOutcome.current, opts.quiet);
}
