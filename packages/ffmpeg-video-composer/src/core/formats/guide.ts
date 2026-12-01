// The formats vocabulary for agents (motionCatalog().formats): syntax, merge rules and art direction.

import { NAMED_FORMATS } from '../aspect';

export const FORMATS_ART_DIRECTION =
  'One story, separate compositions: when a video ships in several orientations, declare `formats` and ' +
  'recompose each one instead of cropping. Vertical (portrait) = fewer simultaneous elements, larger type, ' +
  'a stronger top-to-bottom hierarchy and its own camera path; square = tighter typography and shorter holds; feed (4:5) and tall (2:3) lean portrait, so reuse the ' +
  'portrait recomposition with a little less height; classic (4:3) and cinema (21:9) lean landscape (cinema is ' +
  'very wide: keep titles in the centre third). ' +
  'Keep the same sections in the same order in every format; drop a beat with remove rather than reordering.';

export const FORMATS_GUIDE = {
  formats: [...NAMED_FORMATS],
  ratios: {
    landscape: '16:9',
    portrait: '9:16',
    square: '1:1',
    feed: '4:5',
    classic: '4:3',
    cinema: '21:9',
    tall: '2:3',
  },
  custom:
    'global.aspect: "W:H" (integers, 1:4 to 4:1) renders any other frame; the short side is global.resolution. ' +
    'Errors: aspect_invalid, aspect_out_of_range.',
  syntax: {
    formats:
      '{ "formats": { "portrait": { "global": { …patch… }, "sections": { "<section name>": { …patch… } } } } } ' +
      'at the descriptor top level (it patches both global and sections, so it sits beside them).',
    marker:
      '{ "$format": { "landscape": v, "portrait": v, "square": v, "feed": v, "classic": v, "cinema": v, "tall": v, ' +
      '"default": v } } in place of any value: resolves to the rendering format, else its nearest base format ' +
      '(feed and tall: portrait; classic and cinema: landscape; a custom ratio: the nearest of the three), ' +
      'else default. Formats overrides fall back the same way.',
    select:
      'The format is the output orientation: ProjectConfig.format, `leclap render --format portrait`, ' +
      '`--formats all|landscape,portrait` (one <output>-<format>.mp4 each), compose_video { format }; ' +
      'otherwise global.orientation or the global.platform default.',
  },
  merge: [
    'Objects merge key by key; arrays and scalars replace; null deletes a key.',
    'sections.<name>: { "remove": true } drops that section in this format.',
    'Arrays with ids (kinetic, graphics, filters): { "byId": { "<id>": { …patch… } } } patches elements in place; ' +
      '{ "<id>": { "remove": true } } drops one; any other array value replaces the whole array.',
    'A format branch (marker value or formats override) is always in its own frame, even when it restates the ' +
      "default's value: feed 640 is 640 px of the feed frame; only the default is the authored position.",
    'Markers resolve first, then the format patch applies, then markers inside the patch resolve.',
    'global.orientation is always the format; set global.platform per format for its safe zones.',
  ],
  validation: [
    'Every declared format (the base one, each formats key, each format a marker names) is validated ' +
      'separately; a finding only some formats raise names them: "[portrait] …".',
    'format_crop_only: a declared format with no overrides at all (a crop, not a composition).',
    'format_story_diverges: a format whose sections differ from the base story beyond explicit removals.',
    'spin_aspect_fallback: spin / spin-ccw crossfades in a frame too wide or tall for the turn (wider or taller than about 3.3:1 at 720p, ' +
      '2.65:1 at 1080p, 1.8:1 at 4k); pick another transition for that ratio.',
  ],
  artDirection: FORMATS_ART_DIRECTION,
};
