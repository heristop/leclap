// The rounded corners of a `comparison` pane: the pane picture takes a generated white plate as its alpha. A wipe
// rounds the composed pane once, after the after is laid over the before, because overlay drops alpha.

import type { FilterGraphChain } from '@/core/types';
import type { Rect } from '@/core/layout/comparison-geometry';
import type { LayoutEnv } from './layout-env';

const P = 'cmp_';

export interface PaneBuild {
  chains: FilterGraphChain[];
  /** Pad the overlay reads. */
  pad: string;
}

export function relabel(chain: FilterGraphChain, from: string, to: string): FilterGraphChain {
  return { ...chain, outputs: chain.outputs?.map((output) => (output === from ? to : output)) };
}

/**
 * The rounded-corner mask of a pane: a black canvas with the generated white plate laid on it, as alpha. `inner`
 * writes the picture `cmp_q<tag>`; the rounded pane is `cmp_p<tag>`.
 */
export function roundedChains(
  pane: { radius: number; rect: Rect; tag: number | string },
  inner: FilterGraphChain[],
  env: LayoutEnv
): PaneBuild {
  const { radius, rect, tag } = pane;
  const mask = env.input(`cmp_mask_${tag}`, {
    url: `panel:w=${rect.w},h=${rect.h},r=${radius},c=ffffff,o=1`,
    still: true,
  });
  const out = `${P}p${tag}`;
  const picture = `${P}q${tag}`;

  // Without the plate the picture stream is the pane itself.
  if (!mask) return { chains: inner.map((chain) => relabel(chain, picture, out)), pad: out };

  return {
    chains: [
      ...inner,
      {
        filters: [{ type: 'color', value: `c=black:s=${rect.w}x${rect.h}:r=${env.fps}` }],
        outputs: [`${P}z${tag}`],
      },
      {
        inputs: [`${P}z${tag}`, mask],
        filters: [
          { type: 'overlay', value: '0:0:format=rgb' },
          { type: 'format', value: 'gray' },
        ],
        outputs: [`${P}m${tag}`],
      },
      { inputs: [picture, `${P}m${tag}`], filters: [{ type: 'alphamerge' }], outputs: [out] },
    ],
    pad: out,
  };
}
