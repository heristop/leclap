// The before-and-after film on /autotrim: one real interview, as filmed then autotrimmed, sound on. Rendered in the
// brand-motion repo (`node render-autotrim.ts`) and served from public/videos/autotrim as plain blobs, like the
// landing's films. The clip it cuts from is credited under the player, as its licence asks.

export interface AutotrimCredit {
  /** What the clip shows, as its source titles it. */
  title: string;
  author: string;
  /** The licence's short name, e.g. "CC BY 3.0", and its text. */
  license: string;
  licenseUrl: string;
  /** The clip's page on its source (Wikimedia Commons). */
  url: string;
}

export interface AutotrimDemo {
  mp4: string;
  poster: string;
  credits: readonly AutotrimCredit[];
}

export const AUTOTRIM_DEMO: AutotrimDemo = {
  mp4: '/videos/autotrim/autotrim-before-after.mp4',
  poster: '/videos/autotrim/autotrim-before-after.webp',
  credits: [
    {
      title: 'David Korten, The Green Interview',
      author: 'The Green Interview',
      license: 'CC BY 3.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
      url: 'https://commons.wikimedia.org/wiki/File:David_Korten,_The_Green_Interview.webm',
    },
  ],
};
