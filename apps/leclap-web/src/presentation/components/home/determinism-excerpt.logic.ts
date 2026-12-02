// examples/motion-design/your-clip.json as the stage prints it: trimmed to the lines each beat lights (labels,
// defaults, descriptions, alignment, reveals, the cards' logo placement and the subtitle fitting left out), still valid JSON, its values the real template's
// (determinism-excerpt.logic.test.ts checks them against the file). Which lines each beat lights, the values a run
// puts in a line's slots, and the music level a line sets are here, pure.
import { slotValue, type DeterminismRun, type FieldName } from './determinism-runs.logic';
import type { Beat } from './determinism-stage.logic';

export const EXCERPT = `{
  "global": {
    "transition": { "type": "fade", "duration": 0.4 },
    "music": { "name": "lofi-study.mp3" },
    "audio": {
      "musicVolume": 1, "musicFade": 0.4,
      "ducking": true
    },
    "watermark": {
      "url": "pictures/open-clinic-mark.png",
      "position": "top-right",
      "scale": 0.155, "opacity": 1, "margin": 36
    },
    "fields": {
      "clip": { "type": "media" },
      "name": { "type": "text", "maxLength": 28 },
      "role": { "type": "text", "maxLength": 24 },
      "show": { "type": "text", "maxLength": 24 },
      "line": { "type": "text", "maxLength": 64 },
      "accent": { "type": "color" }
    }
  },
  "sections": [{
    "type": "color_background",
    "options": {
      "duration": 1.6, "musicVolume": 1
    },
    "inputs": [{
      "type": "image",
      "url": "pictures/open-clinic-mark.png"
    }],
    "titleCard": {
      "headline": { "en": "{{ show }}" },
      "accent": "{{ accent }}"
    }
  }, {
    "type": "video",
    "options": {
      "videoUrl": "{{ clip }}",
      "musicVolume": 0.25
    },
    "lowerThird": {
      "position": "top",
      "title": { "en": "{{ name }}" },
      "subtitle": { "en": "{{ role }}, {{ show }}" },
      "accent": "{{ accent }}"
    },
    "subtitles": {
      "cues": [{
        "at": 0.4, "end": 3.2,
        "text": "{{ line }}"
      }],
      "style": "boxed", "karaoke": "word",
      "activeColor": "{{ accent }}"
    }
  }, {
    "type": "color_background",
    "options": {
      "duration": 1.8, "musicVolume": 1
    },
    "inputs": [{
      "type": "image",
      "url": "pictures/open-clinic-mark.png"
    }],
    "titleCard": {
      "headline": { "en": "{{ name }}" },
      "subtitle": { "en": "{{ show }}" }
    }
  }]
}`;

export const LINES: readonly string[] = EXCERPT.split('\n');

/** The 0-based lines whose text matches each of `needles`, in file order. */
const linesWith = (...needles: readonly string[]) =>
  LINES.flatMap((text, index) => (needles.some((needle) => text.includes(needle)) ? [index] : []));

const declares = (field: FieldName) => `"${field}": { "type"`;
const fills = (field: FieldName) => `{{ ${field} }}`;

const indentOf = (text: string) => text.length - text.trimStart().length;

/** A line and, when it opens an object or a list, every line up to the one that closes it. */
const blockAt = (start: number): number[] => {
  const head = LINES[start] ?? '';

  if (!/[{[]$/.test(head.trimEnd())) return [start];

  const end = LINES.findIndex(
    (text, index) => index > start && indentOf(text) === indentOf(head) && /^[}\]]/.test(text.trim())
  );

  return Array.from({ length: (end === -1 ? start : end) - start + 1 }, (_, offset) => start + offset);
};

/** The blocks that open on each line matching one of `needles`. */
const blocksWith = (...needles: readonly string[]) =>
  [...new Set(linesWith(...needles).flatMap(blockAt))].sort((a, b) => a - b);

/** A section of the file: from its "type" line up to the line that closes it. */
const sectionLines = (type: string, nth: number) => {
  const start = linesWith(`"type": "${type}"`)[nth] ?? 0;
  const end = LINES.findIndex((text, index) => index > start && /^ {2}\}/.test(text));

  return Array.from({ length: end - start }, (_, offset) => start + offset);
};

/** What each beat lights: the part of the file that draws what the frame shows. */
const LIT: Record<Beat, readonly number[]> = {
  intro: sectionLines('color_background', 0),
  transition: linesWith('"transition"'),
  clip: linesWith(declares('clip'), fills('clip')),
  name: linesWith(declares('name'), '"title": { "en": "{{ name }}" }'),
  role: linesWith(declares('role'), declares('show'), fills('role')),
  accent: linesWith(declares('accent'), fills('accent')),
  logo: blocksWith('"watermark"', '"inputs"'),
  music: blocksWith('"music"', '"audio"', '"musicVolume"', '"subtitles"'),
  outro: sectionLines('color_background', 1),
  inputs: linesWith(...(['clip', 'name', 'role', 'show', 'line', 'accent'] as const).map(fills)),
  change: linesWith(declares('accent'), fills('accent')),
  again: linesWith(...(['clip', 'name', 'role', 'show', 'line', 'accent'] as const).map(fills)),
};

export const litLines = (beat: Beat): readonly number[] => LIT[beat];

/** One value a run puts in a slotted string of a line, painted with its swatch when it is the accent. */
export interface SlotChip {
  text: string;
  swatch?: string;
}

const FIELD = /\{\{ (clip|name|role|show|line|accent) \}\}/g;

/** Each quoted string of a line that holds a slot, filled with a run's values: the clip by its file name. */
export const slotChips = (line: string, run: DeterminismRun): SlotChip[] =>
  [...line.matchAll(/"([^"]*\{\{[^"]*)"/g)].map(([, text = '']) => {
    const filled = text.replace(FIELD, (_, field: FieldName) => slotValue(run, field));
    const accent = text.trim() === fills('accent');

    return accent ? { text: filled, swatch: filled } : { text: filled };
  });

/** The music level a line sets (`"musicVolume": 0.25`), or none. */
export const musicLevel = (line: string): number | null => {
  const match = line.match(/"musicVolume": ([\d.]+)/);

  return match ? Number(match[1]) : null;
};

/** A lit row as the panel lays it out: its edges from the top of the file, in pixels, and how much it counts. */
export interface LitRow {
  top: number;
  bottom: number;
  weight: number;
}

/** A line a run's value lands in counts for three declarations: its value is what the frame shows. */
export const litWeight = (index: number): number => ((LINES[index] ?? '').includes('{{') ? 3 : 1);

/**
 * The lit rows a panel `room` pixels tall should hold, as the first and last of them: every one when they fit, or
 * the stretch that carries the most weight, the earliest on a tie, so a beat whose lines are spread through the file
 * lands on the part that says the most rather than on whichever comes first.
 */
export const densestSpan = (rows: readonly LitRow[], room: number): { first: number; last: number } | null => {
  const spans = rows.map((head, first) => {
    const reach = rows.findIndex((row, index) => index > first && row.bottom - head.top > room);
    const last = (reach === -1 ? rows.length : reach) - 1;
    const weight = rows.slice(first, last + 1).reduce((sum, row) => sum + row.weight, 0);

    return { first, last, weight };
  });

  const best = spans.reduce<(typeof spans)[number] | null>(
    (held, span) => (held === null || span.weight > held.weight ? span : held),
    null
  );

  return best && { first: best.first, last: best.last };
};
