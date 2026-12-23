// The rounded corners of a `comparison` pane: the pane picture takes a generated white plate as its alpha. A wipe
// rounds the composed pane once, after the after is laid over the before, because overlay drops alpha.

import type { FilterGraphChain } from '@/core/types';
import type { Rect, Size } from '@/core/layout/comparison-geometry';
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

/** A mask of `size`: black, with the generated white plate laid at `at`, in grey for alphamerge. */
export function plateMask(
  mask: { plate: string; size: Size; at: { x: number; y: number }; fps: number },
  pads: { canvas: string; out: string }
): FilterGraphChain[] {
  const { plate, size, at, fps } = mask;

  return [
    { filters: [{ type: 'color', value: `c=black:s=${size.w}x${size.h}:r=${fps}` }], outputs: [pads.canvas] },
    {
      inputs: [pads.canvas, plate],
      filters: [
        { type: 'overlay', value: `${at.x}:${at.y}:format=rgb` },
        { type: 'format', value: 'gray' },
      ],
      outputs: [pads.out],
    },
  ];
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
      ...plateMask(
        { plate: mask, size: rect, at: { x: 0, y: 0 }, fps: env.fps },
        { canvas: `${P}z${tag}`, out: `${P}m${tag}` }
      ),
      { inputs: [picture, `${P}m${tag}`], filters: [{ type: 'alphamerge' }], outputs: [out] },
    ],
    pad: out,
  };
}
