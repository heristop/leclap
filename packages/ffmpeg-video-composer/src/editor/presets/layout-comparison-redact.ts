// A `comparison` pane's `redact`: the rects pixelate in the capture's own pixels, as the first nodes of the pane's
// chain, before trim, slow motion, fit, zoom and hold. The pane's raw capture stream is then read by the redact
// chain and by nothing else, which assertPaneRedacted proves on the finished chains. A redaction that cannot be
// applied (capture size unknown, a filter absent from the build) is an error, never a skipped effect.

import type { FilterGraphChain } from '@/core/types';
import type { Size } from '@/core/layout/comparison-geometry';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { REDACT_DEFAULT_BLOCK } from '../../schemas/redact.schemas';
import { RedactError, redactChains } from './redact-chain';
import type { LayoutEnv } from './layout-env';

// The filters the redact chain is made of (redact-chain.ts); one absent from the build stops the render.
const REDACT_FILTERS = ['split', 'crop', 'scale', 'overlay'];

/** What a pane's redaction reads: its layout, its place in it, its capture size and the build's filters. */
export interface PaneRedactSite {
  layout: ComparisonLayout;
  index: number;
  size: Size | null;
  env: Pick<LayoutEnv, 'missing'>;
}

function unavailable(index: number, reason: string): RedactError {
  return new RedactError(
    'redact_unavailable',
    `comparison pane ${index}: ${reason}; the render stops rather than skip a redaction`
  );
}

function chainsOf(site: PaneRedactSite, raw: string, out: string): FilterGraphChain[] {
  const { layout, index, size, env } = site;
  const missing = REDACT_FILTERS.filter((filter) => env.missing?.has(filter));

  if (missing.length > 0) throw unavailable(index, `${missing.join(', ')} is absent from this FFmpeg build`);

  if (!size) {
    throw unavailable(index, 'the capture size is unknown (not probed; a declared pane size is never used to redact)');
  }

  const block = layout.redactBlock ?? REDACT_DEFAULT_BLOCK;

  return redactChains(
    layout.panes[index].redact ?? [],
    { width: size.w, height: size.h },
    block,
    { in: raw, out },
    `cmp_r${index}_`
  );
}

/** Throws `redact_unavailable` unless `chains` read `raw` once, as a split into the redact, which makes `out`. */
export function assertPaneRedacted(chains: readonly FilterGraphChain[], raw: string, index: number): void {
  const readers = chains.filter((chain) => chain.inputs?.includes(raw));
  const [first] = readers;
  const redacted = readers.length === 1 && first.filters[0]?.type === 'split';

  if (!redacted || first.outputs?.[0] !== `cmp_r${index}_base`) {
    throw unavailable(index, `the capture is read by ${readers.length} chains and not only by the redact chain`);
  }

  if (!chains.some((chain) => chain.outputs?.includes(`cmp_r${index}`))) {
    throw unavailable(index, 'the redact chain does not produce the picture the pane goes on to read');
  }

  if (!chains.some((chain) => chain.inputs?.includes(`cmp_r${index}`))) {
    throw unavailable(index, 'nothing reads the redacted picture');
  }
}

/** A pane with no capture input is left empty; one that asked for a redaction stops the render instead. */
export function skippedPane(layout: ComparisonLayout, index: number): null {
  if (layout.panes[index].redact?.length) {
    throw unavailable(index, "only a media capture can be redacted, and this pane's source is not one");
  }

  return null;
}

/**
 * The pane's chains behind its redaction: `legs` builds them from the picture they read (the redacted capture,
 * or the raw one for a pane with no `redact`, whose chains are then exactly the legs').
 */
export function redactedLegs(
  site: PaneRedactSite,
  raw: string,
  legs: (picture: string) => FilterGraphChain[]
): FilterGraphChain[] {
  if (!site.layout.panes[site.index].redact?.length) return legs(raw);

  const picture = `cmp_r${site.index}`;
  const chains = [...chainsOf(site, raw, picture), ...legs(picture)];

  assertPaneRedacted(chains, raw, site.index);

  return chains;
}
