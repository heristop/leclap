// A `comparison` pane's `redact`: the rects pixelate in the capture's own pixels, as the first nodes of the pane's
// chain, before trim, slow motion, fit, zoom and hold. The pane's raw capture stream is then read by the redact
// chain and by nothing else, which assertPaneRedacted proves on the finished chains. A redaction that cannot be
// applied (capture size unknown, a filter absent from the build) is an error, never a skipped effect. The
// walkthrough pane redacts through the same redactedSourceLegs, under its own pad prefix.
import type { FilterGraphChain } from '@/core/types';
import type { Size } from '@/core/layout/comparison-geometry';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { REDACT_DEFAULT_BLOCK, type RedactRect } from '../../schemas/redact.schemas';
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

/**
 * What any capture's redaction reads: its rects, block and probed size, the build's missing filters, the pad
 * names of its chain (`prefix`, then `picture`, the redacted capture) and the `owner` its errors name.
 */
export interface SourceRedactSite {
  rects: RedactRect[];
  block: number;
  size: Size | null;
  missing?: ReadonlySet<string>;
  prefix: string;
  picture: string;
  owner: string;
}

type RedactPads = Pick<SourceRedactSite, 'prefix' | 'picture' | 'owner'>;

function unavailable(owner: string, reason: string): RedactError {
  return new RedactError('redact_unavailable', `${owner}: ${reason}; the render stops rather than skip a redaction`);
}

function paneSite(site: PaneRedactSite): SourceRedactSite {
  const { layout, index, size, env } = site;

  return {
    rects: layout.panes[index].redact ?? [],
    block: layout.redactBlock ?? REDACT_DEFAULT_BLOCK,
    size,
    missing: env.missing,
    ...panePads(index),
  };
}

function panePads(index: number): RedactPads {
  return { prefix: `cmp_r${index}_`, picture: `cmp_r${index}`, owner: `comparison pane ${index}` };
}

function chainsOf(site: SourceRedactSite, raw: string): FilterGraphChain[] {
  const { size, owner } = site;
  const missing = REDACT_FILTERS.filter((filter) => site.missing?.has(filter));

  if (missing.length > 0) throw unavailable(owner, `${missing.join(', ')} is absent from this FFmpeg build`);

  if (!size) {
    throw unavailable(owner, 'the capture size is unknown (not probed; a declared pane size is never used to redact)');
  }

  return redactChains(
    site.rects,
    { width: size.w, height: size.h },
    site.block,
    { in: raw, out: site.picture },
    site.prefix
  );
}

/** Throws `redact_unavailable` unless `chains` read `raw` once, as a split into the redact, which makes the picture. */
function assertRedacted(chains: readonly FilterGraphChain[], raw: string, pads: RedactPads): void {
  const readers = chains.filter((chain) => chain.inputs?.includes(raw));
  const [first] = readers;
  const redacted = readers.length === 1 && first.filters[0]?.type === 'split';

  if (!redacted || first.outputs?.[0] !== `${pads.prefix}base`) {
    throw unavailable(pads.owner, `the capture is read by ${readers.length} chains and not only by the redact chain`);
  }

  if (!chains.some((chain) => chain.outputs?.includes(pads.picture))) {
    throw unavailable(pads.owner, 'the redact chain does not produce the picture the pane goes on to read');
  }

  if (!chains.some((chain) => chain.inputs?.includes(pads.picture))) {
    throw unavailable(pads.owner, 'nothing reads the redacted picture');
  }
}

/** Throws `redact_unavailable` unless `chains` read `raw` once, as a split into the redact, which makes `out`. */
export function assertPaneRedacted(chains: readonly FilterGraphChain[], raw: string, index: number): void {
  assertRedacted(chains, raw, panePads(index));
}

/** A pane with no capture input is left empty; one that asked for a redaction stops the render instead. */
export function skippedPane(layout: ComparisonLayout, index: number): null {
  if (layout.panes[index].redact?.length) {
    throw unavailable(
      `comparison pane ${index}`,
      "only a media capture can be redacted, and this pane's source is not one"
    );
  }

  return null;
}

/**
 * A capture's chains behind its redaction: `legs` builds them from the picture they read (the redacted capture,
 * or the raw one when there is nothing to redact, whose chains are then exactly the legs'). Shared by the
 * comparison panes (`cmp_r<i>_`) and the walkthrough pane (`wlk_r_`).
 */
export function redactedSourceLegs(
  site: SourceRedactSite,
  raw: string,
  legs: (picture: string) => FilterGraphChain[]
): FilterGraphChain[] {
  if (site.rects.length === 0) return legs(raw);

  const chains = [...chainsOf(site, raw), ...legs(site.picture)];

  assertRedacted(chains, raw, site);

  return chains;
}

/** The comparison pane's chains behind its redaction (redactedSourceLegs with the pane's `cmp_r<i>_` pads). */
export function redactedLegs(
  site: PaneRedactSite,
  raw: string,
  legs: (picture: string) => FilterGraphChain[]
): FilterGraphChain[] {
  return redactedSourceLegs(paneSite(site), raw, legs);
}
