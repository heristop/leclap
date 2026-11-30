import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONCEPT_AUDIO,
  CONCEPT_CUTS,
  CONCEPT_EXCERPT,
  CONCEPT_FORMATS,
  CONCEPT_LANES,
  CONCEPT_LENGTH,
  CONCEPT_SECTIONS,
} from './concept-sample';
import { lineSections } from './concept-scroll.logic';

type Json = Record<string, unknown>;

const template = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../../../examples/motion-design/formats.json', import.meta.url)), 'utf8')
) as { global: Json; sections: Json[]; formats: Json };

/** `excerpt` is `source` with keys left out: every key it keeps carries the source's value, at every depth. */
const expectTrimmedFrom = (excerpt: unknown, source: unknown, path: string) => {
  if (excerpt === null || typeof excerpt !== 'object') {
    expect(excerpt, path).toEqual(source);

    return;
  }

  expect(source, path).toBeTypeOf('object');

  for (const [key, value] of Object.entries(excerpt)) expectTrimmedFrom(value, (source as Json)[key], `${path}.${key}`);
};

/** A value as the landscape render resolves it: a `$format` map's landscape entry, else its default. */
const landscape = (value: unknown): unknown => {
  const map = (value as { $format?: Json } | null)?.$format;

  return map ? (map.landscape ?? map.default) : value;
};

const kinetic = (section: Json) => (section.kinetic ?? []) as (Json & { text?: Json })[];

describe('the formats excerpt', () => {
  const excerpt = JSON.parse(CONCEPT_EXCERPT) as { sections: Json[] };

  it('is the template itself, trimmed: every key it keeps has the template’s value', () => {
    expectTrimmedFrom(excerpt, template, 'formats');
  });

  it('shows every section, in order, and every text the render puts on screen', () => {
    expect(excerpt.sections.map(({ name }) => name)).toEqual(template.sections.map(({ name }) => name));

    const texts = template.sections.flatMap(kinetic).flatMap(({ text }) => (text?.en ? [text.en as string] : []));

    expect(texts.length).toBeGreaterThan(5);
    for (const text of texts) expect(CONCEPT_EXCERPT, text).toContain(`"${text}"`);
  });

  it('fits the pane unwrapped on desktop', () => {
    for (const line of CONCEPT_EXCERPT.split('\n')) expect(line.length, line).toBeLessThanOrEqual(51);
  });

  it('lets every section of the timeline light its own lines', () => {
    const sections = lineSections(
      CONCEPT_EXCERPT.split('\n'),
      CONCEPT_SECTIONS.map(({ name }) => name)
    );

    for (const index of CONCEPT_SECTIONS.keys()) expect(sections).toContain(index);
  });
});

describe('the formats timeline', () => {
  it('follows the landscape render section by section', () => {
    let at = 0;

    for (const [index, section] of template.sections.entries()) {
      const duration = landscape((section.options as Json).duration);

      expect(CONCEPT_SECTIONS[index]).toEqual({ name: section.name, at: Number(at.toFixed(2)), duration });
      at += duration as number;
    }
    expect(CONCEPT_LENGTH).toBeCloseTo(at, 6);
  });

  it('draws the presets, camera moves, graphics and cuts the template asks for, where it asks for them', () => {
    const chips = (pick: (section: Json) => { at: number; label: string }[]) =>
      template.sections.flatMap((section, index) =>
        pick(section).map(({ at, label }) => ({ at: Number((CONCEPT_SECTIONS[index].at + at).toFixed(2)), label }))
      );
    const lane = (key: string) => CONCEPT_LANES.find((candidate) => candidate.key === key)?.chips;

    expect(lane('kinetic')).toEqual(
      chips((section) =>
        kinetic(section)
          .slice(0, 1)
          .map(({ preset }) => ({ at: 0, label: preset as string }))
      )
    );
    expect(lane('camera')).toEqual(
      chips((section) => (section.camera ? [{ at: 0, label: (section.camera as Json).preset as string }] : []))
    );
    expect(lane('graphics')).toEqual(
      chips((section) =>
        ((section.graphics ?? []) as Json[]).map(({ at, type }) => ({ at: at as number, label: type as string }))
      )
    );
    expect((template.global.transition as Json).type).toBe('cut');
    expect(CONCEPT_CUTS).toEqual(CONCEPT_SECTIONS.slice(1).map(({ at }) => at));
  });

  it('fans out into the formats the template declares, landscape first', () => {
    expect(CONCEPT_FORMATS.map(({ id }) => id)).toEqual([
      template.global.orientation,
      ...Object.keys(template.formats),
    ]);
  });
});

describe('the formats music', () => {
  const audio = template.global.audio as { musicVolume: number; automation: { at: number | string; volume: number }[] };
  const music = template.global.music as { name: string };

  it('is the bundled track and the mix the template declares', () => {
    expect(template.global.musicEnabled).toBe(true);
    expect(music.name).toBe(`${CONCEPT_AUDIO.track}.mp3`);
    expect(audio.musicVolume).toBe(CONCEPT_AUDIO.volume);
  });

  it('ramps in and out over the fades the timeline draws', () => {
    expect(audio.automation).toEqual([
      { at: 0, volume: 0 },
      { at: CONCEPT_AUDIO.fadeIn, volume: 1 },
      { at: `end - ${CONCEPT_AUDIO.fadeOut}`, volume: 1 },
      { at: 'end', volume: 0 },
    ]);
    expect(CONCEPT_AUDIO.fadeIn + CONCEPT_AUDIO.fadeOut).toBeLessThan(CONCEPT_LENGTH);
  });

  it('shows the global audio lines in the excerpt, as the template has them', () => {
    const excerpt = JSON.parse(CONCEPT_EXCERPT) as { global: { music: unknown; audio: unknown } };

    expect(excerpt.global.music).toEqual(music);
    expect(excerpt.global.audio).toEqual(audio);
  });
});
