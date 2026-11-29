import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TYPE_IMPACT_LENGTH, TYPE_IMPACT_SCENES, formatSeconds, revealSpan, sceneAt } from './type-impact-scenes.logic';

type Json = Record<string, unknown>;

const template = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../../../../examples/motion-design/type-impact.json', import.meta.url)),
    'utf8'
  )
) as { global: Json; sections: Json[] };

/** `excerpt` is `source` with keys left out: every key it keeps carries the source's value, at every depth. */
const expectTrimmedFrom = (excerpt: unknown, source: unknown, path: string) => {
  if (excerpt === null || typeof excerpt !== 'object') {
    expect(excerpt, path).toEqual(source);

    return;
  }

  expect(source, path).toBeTypeOf('object');

  for (const [key, value] of Object.entries(excerpt)) {
    expectTrimmedFrom(value, (source as Json)[key], `${path}.${key}`);
  }
};

type Reveal = { type: string; delay: number; duration: number };

/** What a section puts on screen, in order: each drawtext, or a title card's headline then its staggered subtitle. */
const onScreen = (section: Json): { text: string; reveal: Reveal }[] => {
  const pick = (reveal: Json, delay: number): Reveal => ({
    type: reveal.type as string,
    delay,
    duration: reveal.duration as number,
  });

  if (section.titleCard) {
    const card = section.titleCard as Json & { reveal: Json };
    const delay = card.reveal.delay as number;
    const stagger = card.stagger as number;

    return [
      { text: (card.headline as Json).en as string, reveal: pick(card.reveal, delay) },
      { text: (card.subtitle as Json).en as string, reveal: pick(card.reveal, Number((delay + stagger).toFixed(2))) },
    ];
  }

  return (section.filters as (Json & { values: Json; reveal: Json })[])
    .filter(({ type }) => type === 'drawtext')
    .map((filter) => ({
      text: (filter.values.text as Json).en as string,
      reveal: pick(filter.reveal, filter.reveal.delay as number),
    }));
};

describe('the type-impact excerpts', () => {
  it('follow the sample section by section, in order', () => {
    expect(TYPE_IMPACT_SCENES.map(({ name }) => name)).toEqual(template.sections.map(({ name }) => name));
  });

  it('are the template itself, trimmed: no key or value of their own', () => {
    for (const { code, name } of TYPE_IMPACT_SCENES) {
      const excerpt = JSON.parse(code) as { global: Json; sections: Json[] };
      const source = template.sections.find((section) => section.name === name);

      expect(excerpt.sections).toHaveLength(1);
      expectTrimmedFrom(excerpt.global, template.global, `${name}.global`);
      expectTrimmedFrom(excerpt.sections[0], source, name);
    }
  });

  it('show every text the section puts on screen, each with its reveal, as the trace reads them', () => {
    for (const scene of TYPE_IMPACT_SCENES) {
      const section = template.sections.find(({ name }) => name === scene.name) as Json;
      const options = section.options as Json;

      expect(scene.duration).toBe(options.duration);
      expect(scene.lines).toEqual(onScreen(section));

      for (const { text } of scene.lines) expect(scene.code).toContain(`"${text}"`);
    }
  });

  it('start where the section before them ends, and add up to the render', () => {
    let clock = 0;

    for (const { start, duration } of TYPE_IMPACT_SCENES) {
      expect(start).toBeCloseTo(clock, 6);
      clock += duration;
    }

    expect(TYPE_IMPACT_LENGTH).toBeCloseTo(9.8, 6);
  });

  it('share one shape line for line between the drawtext sections, so a cut only changes the values', () => {
    const [impact, counterpoint] = TYPE_IMPACT_SCENES.map(({ code }) => code.split('\n'));

    expect(counterpoint).toHaveLength(impact.length);
    const shape = (line: string) => line.replace(/"[^"]*"|[\d.]+/g, '_');

    expect(counterpoint.map(shape)).toEqual(impact.map(shape));
  });

  it('keep every line short enough to fit the desktop pane unwrapped', () => {
    for (const { code } of TYPE_IMPACT_SCENES) {
      for (const line of code.split('\n')) expect(line.length, line).toBeLessThanOrEqual(60);
    }
  });

  it('light every text, its reveal and the section length in every excerpt', () => {
    for (const { code, marks } of TYPE_IMPACT_SCENES) {
      const lines = code.split('\n');
      const lit = (text: string) => marks[lines.findIndex((line) => line.includes(`"${text}"`))];

      for (const { text } of TYPE_IMPACT_SCENES.find((scene) => scene.code === code)?.lines ?? []) {
        expect(lit(text), text).toBe('text');
      }
      expect(marks.filter((mark) => mark === 'section')).toHaveLength(1);
      expect(marks.filter((mark) => mark === 'reveal').length).toBeGreaterThan(0);
    }
  });
});

describe('sceneAt', () => {
  it('follows the render through each section: the title arriving, then at rest', () => {
    expect(sceneAt(0)).toEqual({ scene: 0, phase: 'reveal' });
    expect(sceneAt(0.5)).toEqual({ scene: 0, phase: 'reveal' });
    expect(sceneAt(1.2)).toEqual({ scene: 0, phase: 'rest' });
    expect(sceneAt(3.19)).toEqual({ scene: 0, phase: 'rest' });
    expect(sceneAt(3.2)).toEqual({ scene: 1, phase: 'reveal' });
    expect(sceneAt(4.5)).toEqual({ scene: 1, phase: 'rest' });
    expect(sceneAt(6.4)).toEqual({ scene: 2, phase: 'reveal' });
    expect(sceneAt(9.79)).toEqual({ scene: 2, phase: 'rest' });
  });

  it('holds the last section past the end and the first before the start', () => {
    expect(sceneAt(12)).toEqual({ scene: 2, phase: 'rest' });
    expect(sceneAt(-1)).toEqual({ scene: 0, phase: 'reveal' });
  });
});

describe('revealSpan and formatSeconds', () => {
  it('place each reveal on the render clock', () => {
    expect(TYPE_IMPACT_SCENES.map(revealSpan).map(({ from, to }) => [formatSeconds(from), formatSeconds(to)])).toEqual([
      ['0.04', '0.73'],
      ['3.22', '3.88'],
      ['6.46', '6.87'],
    ]);
  });

  it('prints whole and tenth seconds with one decimal', () => {
    expect(formatSeconds(3.2)).toBe('3.2');
    expect(formatSeconds(0)).toBe('0.0');
    expect(formatSeconds(9.8)).toBe('9.8');
  });
});
