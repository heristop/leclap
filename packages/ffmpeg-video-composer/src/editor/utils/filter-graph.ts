// Renders an engine-internal sub-graph (Filter.graph) into filtergraph text, so a lowering that branches
// — a text mask merged into a gradient, panes composited into a split screen — can still sit in a
// section's linear filter list. The fragment is spliced where the filter stood:
//
//   …,scale=…,<chain0>[a];<source chain>[b];[a][b]overlay=0:0,<next filter>…
//
// FFmpeg resolves the labels across the whole graph, so this works in a `-vf` chain (sources only: no
// `input:` labels) as well as inside a `-filter_complex` map. Each filter is rendered by the caller
// (FilterManager.addFilter: compat, formatting, escaping); labels are validated here, never trusted.

import type { Filter, FilterGraphChain } from '@/core/types';
import { fnv1a32 } from '@/core/determinism/hash';

const PAD = /^[A-Za-z0-9_]+$/;
// The engine's own sub-graphs (engineGraph) may also use a "." in a label: a namespace no authored name can reach.
const ENGINE_PAD = /^[A-Za-z0-9_.]+$/;
const ENGINE_GRAPHS = new WeakSet<readonly FilterGraphChain[]>();

/** Marks chains the engine built itself, so their labels may use the "." namespace; authored graphs never are. */
export function engineGraph(chains: FilterGraphChain[]): FilterGraphChain[] {
  ENGINE_GRAPHS.add(chains);

  return chains;
}
const INPUT = /^input:([A-Za-z0-9_]+)$/;

/** Resolves a chain label to its filtergraph pad: `input:<key>` → `<index>:v`, else the pad name. */
function padFor(label: string, inputIndex: (key: string) => number | undefined, engine: boolean): string {
  const input = INPUT.exec(label);

  if (input) {
    const index = inputIndex(input[1]);

    if (index === undefined) throw new Error(`[FilterGraph] unregistered input "${input[1]}"`);

    return `${index}:v`;
  }

  if (!(engine ? ENGINE_PAD : PAD).test(label)) throw new Error(`[FilterGraph] invalid pad label "${label}"`);

  return label;
}

/** True when the fragment reads an extra `-i` input, which only a `-filter_complex` graph can do. */
export function graphReadsInputs(chains: readonly FilterGraphChain[]): boolean {
  return chains.some((chain) => (chain.inputs ?? []).some((label) => INPUT.test(label)));
}

/**
 * The filtergraph text of a fragment, chains joined by `;`. An image input that is held or capped (`inputPrep`: an fx
 * sprite read once as a plain `-i`, maybe rasterised smaller than it is drawn) gets a chain of its own right before the
 * chain that reads it: scaled back to its authored size once, then repeated by `loop` as the graph pulls frames. An
 * endless `-loop 1` still is decoded ahead of what is consumed, a full frame of RGBA each time (a 4K ripple read 1.7 GB).
 */
export function renderFilterGraph(
  chains: readonly FilterGraphChain[],
  renderFilter: (filter: Filter) => string,
  inputIndex: (key: string) => number | undefined,
  inputPrep?: (key: string) => { hold: boolean; scaleTo?: string } | undefined
): string {
  const engine = ENGINE_GRAPHS.has(chains);

  return chains
    .flatMap((chain) => {
      const body = chain.filters.map(renderFilter).join(',');
      const outputs = (chain.outputs ?? []).map((label) => `[${padFor(label, inputIndex, engine)}]`).join('');
      const lifted: string[] = [];
      const inputs = (chain.inputs ?? [])
        .map((label, at) => {
          const pad = padFor(label, inputIndex, engine);
          const key = INPUT.exec(label)?.[1];
          const prep = key === undefined ? undefined : inputPrep?.(key);

          if (key === undefined || prep === undefined) return `[${pad}]`;

          const up = `${key}_up_${fnv1a32(`${at}:${body}${outputs}`).toString(36)}`;
          const steps = [
            ...(prep.scaleTo ? [`scale=${prep.scaleTo}:flags=bicubic`] : []),
            ...(prep.hold ? ['loop=loop=-1:size=1'] : []),
          ];

          lifted.push(`[${pad}]${steps.join(',')}[${up}]`);

          return `[${up}]`;
        })
        .join('');

      return [...lifted, `${inputs}${body}${outputs}`];
    })
    .join(';');
}
