// The before-and-after film on /autotrim: real interviews, as filmed then autotrimmed, sound on. Served from the
// web media bundle (scripts/ci/fetch-web-media.sh) at the paths below; `null` until it is in the bundle, and the
// page shows a marked slot in its place. Every clip it cuts from is credited under the player, as its licence asks.

export interface AutotrimCredit {
  /** What the clip shows, as its source titles it. */
  title: string;
  author: string;
  /** SPDX-style short name, e.g. "CC BY-SA 4.0". */
  license: string;
  /** The clip's page on its source (Wikimedia Commons). */
  url: string;
}

export interface AutotrimDemo {
  mp4: string;
  poster: string;
  credits: readonly AutotrimCredit[];
}

/** Where the demo is served once staged: `apps/leclap-web/public/videos/autotrim/`. */
export const AUTOTRIM_DEMO_PATHS = {
  mp4: '/videos/autotrim/autotrim-before-after.mp4',
  poster: '/videos/autotrim/autotrim-before-after.webp',
} as const;

export const AUTOTRIM_DEMO: AutotrimDemo | null = null;
