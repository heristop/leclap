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

  it('show the first title and its reveal, so the timeline and the trace read the same values', () => {
    for (const scene of TYPE_IMPACT_SCENES) {
      const section = template.sections.find(({ name }) => name === scene.name) as Json;
      const options = section.options as Json;
      const first = section.titleCard
        ? (section.titleCard as Json)
        : ((section.filters as Json[])[0] as Json & { values: Json });
      const title = (scene.titleKey === 'headline' ? first.headline : (first.values as Json).text) as Json;
      const reveal = first.reveal as Json;

      expect(scene.duration).toBe(options.duration);
      expect(scene.title).toBe(title.en);
      expect(scene.reveal).toEqual({ type: reveal.type, delay: reveal.delay, duration: reveal.duration });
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

  it('share one shape line for line, so a cut only changes the values that differ', () => {
    const counts = TYPE_IMPACT_SCENES.map(({ code }) => code.split('\n').length);

    expect(new Set(counts).size).toBe(1);
  });

  it('light the title, the reveal and the section length in every excerpt', () => {
    for (const { marks } of TYPE_IMPACT_SCENES) {
      expect(marks.filter((mark) => mark === 'text')).toHaveLength(3);
      expect(marks.filter((mark) => mark === 'section')).toHaveLength(1);
      expect(marks.filter((mark) => mark === 'reveal').length).toBeGreaterThan(2);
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
      ['0.04', '0.42'],
      ['3.22', '3.6'],
      ['6.46', '6.76'],
    ]);
  });

  it('prints whole and tenth seconds with one decimal', () => {
    expect(formatSeconds(3.2)).toBe('3.2');
    expect(formatSeconds(0)).toBe('0.0');
    expect(formatSeconds(9.8)).toBe('9.8');
  });
});
