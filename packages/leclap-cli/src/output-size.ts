import { toAdvisory, type Advisory } from './render-fit.js';
import { EngineFailure } from './render-errors.js';

/** The attachment limit of a pull request on a free plan. */
export const ATTACHMENT_LIMIT_BYTES = 10 * 1024 * 1024;

const MEGABYTE = 1024 * 1024;

/** A size in MB with at most two decimals, trailing zeros dropped (`12.4`, `10`, `0.01`). */
function megabytes(bytes: number): string {
  return String(Math.round((bytes / MEGABYTE) * 100) / 100);
}

/** True when the template declares a `viewports` field: it is an evidence template. */
export function declaresViewports(template: unknown): boolean {
  const global = (template as { global?: { fields?: Record<string, unknown> } } | null)?.global;

  return Boolean(global?.fields && 'viewports' in global.fields);
}

/** The advisory for an evidence output past the attachment limit, else null. */
export function outputSizeAdvisory(input: {
  bytes: number;
  output: string;
  evidence: boolean;
  limitBytes?: number;
}): Advisory | null {
  const { bytes, output, evidence, limitBytes = ATTACHMENT_LIMIT_BYTES } = input;

  if (!evidence || bytes <= limitBytes) return null;

  return toAdvisory({
    code: 'output_over_attachment_limit',
    path: 'output',
    message: `${output} is ${megabytes(bytes)} MB, over the ${megabytes(limitBytes)} MB attachment limit of a pull request on a free plan`,
    hint: 'Lower viewports[].clipSeconds, fps or the number of viewports.',
  });
}

const MAX_SIZE_VALUE = /^(\d+(?:\.\d+)?|\.\d+)\s*(?:mb)?$/i;

/** --max-size in MB, as bytes; undefined when the flag is absent. Takes a plain decimal number, `MB` optional. */
export function parseMaxSize(value: unknown): number | undefined {
  if (value === undefined) return undefined;

  const shown = typeof value === 'string' ? value : JSON.stringify(value);
  const match = MAX_SIZE_VALUE.exec(shown.trim());
  const megabyteCount = match ? Number(match[1]) : Number.NaN;

  if (!(megabyteCount > 0)) throw new Error(`--max-size takes a size in MB above 0, got "${shown}"`);

  return megabyteCount * MEGABYTE;
}

/** The failure message when the output is over --max-size, else null. */
export function maxSizeFailure(bytes: number, output: string, maxBytes: number): string | null {
  if (bytes <= maxBytes) return null;

  return `--max-size: ${output} is ${megabytes(bytes)} MB, over ${megabytes(maxBytes)} MB`;
}

/** A render over --max-size: the video stays on disk; `--json` reports its size. */
export class OutputTooLarge extends EngineFailure {
  constructor(
    message: string,
    readonly bytes: number
  ) {
    super(message);
  }
}

/** The `--json` fields a size failure adds to `{ ok: false, error }`. */
export function sizeFailureJson(error: unknown): Record<string, unknown> {
  return error instanceof OutputTooLarge ? { bytes: error.bytes } : {};
}
