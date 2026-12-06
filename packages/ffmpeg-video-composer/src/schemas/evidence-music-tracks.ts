// The ids of the music library an evidence bed can name (`evidence.music.track`). The engine does not depend on the
// creative kit (the CLI and the MCP server run without it): it keeps the ids, and plays a track by its id as a library
// track (bundled on Node when the host has the library, else fetched from the public catalog, core/asset-source.ts).
// A test of the creative kit pins this list to its MUSIC_LIBRARY, so the two cannot drift apart.

export const EVIDENCE_MUSIC_TRACKS: readonly string[] = [
  'point-being',
  'tropical-cocktail',
  'autumn-day',
  'monkeys-spinning-monkeys',
  'fluffing-a-duck',
  'carefree',
  'the-builder',
  'local-forecast-elevator',
  'lofi-sentimental-jazz',
  'lofi-chill',
  'lofi-hip-hop',
  'party-dance',
  'indie-rock-dreamy',
  'cafe-jazz',
  'once-in-paris',
  'split-memories',
  'sunset-stars',
  'frosty-shadow-of-winter',
  'lofi-jazz-hip-hop',
  'lofi-jazz-music',
  'lofi-cafe',
  'we-jazz-lofi-soul',
  'lofi-chill-audiodollar',
  'chillhop-remain',
  'dreamy-fall-people',
  'chillhop-jazz-coffee-shop',
  'lofi-study',
  'afterword-zen-lofi',
  'chill-hip-hop',
  'oga-lofi-again',
  'oga-lofi-loop',
  'since-2-am',
];

/** The track `evidence.music: true` plays. */
export const EVIDENCE_MUSIC_DEFAULT_TRACK = 'afterword-zen-lofi';

const SAMPLE = 5;

/** Why an id is not a library track, with a few ids that are. */
export function unknownTrackMessage(id: string): string {
  const shown = [
    EVIDENCE_MUSIC_DEFAULT_TRACK,
    ...EVIDENCE_MUSIC_TRACKS.filter((track) => track !== EVIDENCE_MUSIC_DEFAULT_TRACK),
  ];

  return `${id} is not a track of the music library (try ${shown.slice(0, SAMPLE).join(', ')}, ...)`;
}
