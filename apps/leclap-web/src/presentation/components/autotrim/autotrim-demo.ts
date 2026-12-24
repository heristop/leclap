// The film is rendered in the brand-motion repo (`node render-autotrim.ts`) and committed as a plain blob, like the
// landing's films: it does not come from the web media bundle.

export interface AutotrimCredit {
  /** Who speaks: the title its author gave the upload. */
  name: string;
  author: string;
  /** The licence's short name, e.g. "CC BY 3.0", and its text. */
  license: string;
  licenseUrl: string;
  /** Where the clip is published: its author's own upload, then the copy on Wikimedia Commons. */
  sources: readonly { name: string; url: string }[];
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
      name: 'David Korten',
      author: 'The Green Interview',
      license: 'CC BY 3.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
      // The licence is shown on the author's upload as archived on 24 March 2016:
      // https://web.archive.org/web/20160324061556/https://www.youtube.com/watch?v=ysCtpyhmsY4
      sources: [
        { name: 'YouTube', url: 'https://www.youtube.com/watch?v=ysCtpyhmsY4' },
        {
          name: 'Wikimedia Commons',
          url: 'https://commons.wikimedia.org/wiki/File:David_Korten,_The_Green_Interview.webm',
        },
      ],
    },
  ],
};
