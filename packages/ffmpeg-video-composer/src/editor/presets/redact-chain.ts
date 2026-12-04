// Redaction: rects of the capture collapse into square blocks of an absolute size, lowered in the source's own
// pixels (before any fit, scale or zoom), so no frame of the section shows what sits under them. Each rect is
// rounded outward to even pixels, cropped from a split copy, downscaled (area, an average), upscaled by the block
// (nearest neighbour) and cropped back, then overlaid at its place. Only split, crop, scale and overlay: on the
// on-device allowlist. A redaction that cannot be applied is an error, never a skipped effect.

import type { Filter, FilterGraphChain, SectionOptions } from '@/core/types';
import { BaseError } from '../../core/errors/BaseError';
import { REDACT_DEFAULT_BLOCK, type RedactRect } from '../../schemas/redact.schemas';

export interface CaptureSize {
  width: number;
  height: number;
}

export type RedactCode = 'redact_unavailable' | 'redact_outside_capture';

export class RedactError extends BaseError {
  constructor(
    public readonly code: RedactCode,
    message: string
  ) {
    super(`[${code}] ${message}`);
  }
}

function even(value: number, round: (n: number) => number): number {
  return round(value / 2) * 2;
}

/** The rect grown outward to even pixels (x/y down, x+w/y+h up), clamped to the capture; never inward. */
export function outwardRect(rect: RedactRect, capture: CaptureSize): RedactRect {
  const x = even(rect.x, Math.floor);
  const y = even(rect.y, Math.floor);
  const right = Math.min(capture.width, even(rect.x + rect.w, Math.ceil));
  const bottom = Math.min(capture.height, even(rect.y + rect.h, Math.ceil));

  if (right <= x || bottom <= y) {
    throw new RedactError(
      'redact_outside_capture',
      `rect {x:${rect.x}, y:${rect.y}, w:${rect.w}, h:${rect.h}} lies outside the ${capture.width}x${capture.height} capture`
    );
  }

  return { x, y, w: right - x, h: bottom - y };
}

function step(type: string, value: string): Filter {
  return { type, value };
}

function pixelated(rect: RedactRect, block: number): Filter[] {
  const [cols, rows] = [Math.ceil(rect.w / block), Math.ceil(rect.h / block)];

  return [
    step('crop', `${rect.w}:${rect.h}:${rect.x}:${rect.y}`),
    step('scale', `${cols}:${rows}:flags=area`),
    step('scale', `${cols * block}:${rows * block}:flags=neighbor`),
    step('crop', `${rect.w}:${rect.h}:0:0`),
  ];
}

/** The sub-graph chains: the source is split into the picture and one tap per rect, each tap laid back on it. */
function chains(
  rects: RedactRect[],
  capture: CaptureSize,
  block: number,
  label?: { in: string; out: string },
  prefix = 'rd_'
) {
  const outward = rects.map((rect) => outwardRect(rect, capture));
  const taps = outward.map((_, i) => `${prefix}t${i}`);
  const result: FilterGraphChain[] = [
    {
      ...(label && { inputs: [label.in] }),
      filters: [step('split', String(outward.length + 1))],
      outputs: [`${prefix}base`, ...taps],
    },
  ];

  for (const [i, rect] of outward.entries()) {
    result.push({ inputs: [taps[i]], filters: pixelated(rect, block), outputs: [`${prefix}p${i}`] });
  }

  for (const [i, rect] of outward.entries()) {
    const last = i === outward.length - 1;
    const base = i === 0 ? `${prefix}base` : `${prefix}o${i - 1}`;
    const outputs = last ? label && [label.out] : [`${prefix}o${i}`];

    result.push({
      inputs: [base, `${prefix}p${i}`],
      filters: [step('overlay', `${rect.x}:${rect.y}`)],
      ...(outputs && { outputs }),
    });
  }

  return result;
}

function pad(labels?: string[]): string {
  return (labels ?? []).map((l) => `[${l}]`).join('');
}

function text(chain: FilterGraphChain): string {
  const filters = chain.filters.map((f) => `${f.type}=${f.value}`).join(',');

  return `${pad(chain.inputs)}${filters}${pad(chain.outputs)}`;
}

/**
 * The chains pixelating `rects` of `label.in` into `label.out`, their inner pads named `<prefix>…` so several
 * redactions share one graph (a comparison's two panes). The caller owns an empty list.
 */
export function redactChains(
  rects: RedactRect[],
  capture: CaptureSize,
  block: number,
  label: { in: string; out: string },
  prefix: string
): FilterGraphChain[] {
  return chains(rects, capture, block, label, prefix);
}

/** The filtergraph statements pixelating `rects` of `label.in` into `label.out`; none for an empty list. */
export function redactChain(
  rects: RedactRect[],
  capture: CaptureSize,
  block: number,
  label: { in: string; out: string }
): string[] {
  if (rects.length === 0) return [];

  return chains(rects, capture, block, label).map(text);
}

/**
 * The raw filtergraph statement redacting `options.redact` of the stream `from` into the pad `to`, or null when
 * there is nothing to redact. Throws like redactFilter. For the legs that read the source outside the linear chain.
 */
export function redactLeg(
  options: Pick<SectionOptions, 'redact' | 'redactBlock'> | undefined,
  capture: CaptureSize | undefined,
  label: { in: string; out: string }
): string | null {
  const filter = redactFilter(options, capture);

  if (!filter?.graph) return null;

  return chains(options?.redact ?? [], capture as CaptureSize, options?.redactBlock ?? REDACT_DEFAULT_BLOCK, label)
    .map(text)
    .join(';');
}

/**
 * The section-chain filter that redacts `options.redact` (a sub-graph spliced where the filter stands), or null
 * when there is nothing to redact. Throws `redact_unavailable` when the capture's size is unknown.
 */
export function redactFilter(
  options: Pick<SectionOptions, 'redact' | 'redactBlock'> | undefined,
  capture: CaptureSize | undefined
): Filter | null {
  const rects = options?.redact ?? [];

  if (rects.length === 0) return null;

  if (!capture) {
    throw new RedactError(
      'redact_unavailable',
      'options.redact needs the capture size, which could not be probed; the render stops rather than skip a redaction'
    );
  }

  return { type: 'split', graph: chains(rects, capture, options?.redactBlock ?? REDACT_DEFAULT_BLOCK) };
}
