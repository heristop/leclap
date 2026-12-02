import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DETERMINISM_RUNS } from './determinism-runs.logic';
import { BEATS } from './determinism-stage.logic';
import { EXCERPT, LINES, densestSpan, litLines, musicLevel, slotChips } from './determinism-excerpt.logic';

const template = JSON.parse(
  readFileSync(new URL('../../../../../../examples/motion-design/your-clip.json', import.meta.url), 'utf8')
) as {
  global: { transition: object; music: object; audio: object; watermark: object; fields: object };
  // the sections' own keys are read loosely below
  sections: { name: string; options: { duration: number; musicVolume: number } }[];
};
const [run1, run2, run3] = DETERMINISM_RUNS;
const line = (n: number) => LINES[n - 1] ?? '';

describe('the template excerpt', () => {
  it('is valid JSON, so what the page prints could be pasted', () => {
    expect(() => JSON.parse(EXCERPT) as unknown).not.toThrow();
  });

  it('prints the real template’s transition, music, levels and section lengths', () => {
    const excerpt = JSON.parse(EXCERPT) as typeof template;
    const [intro, clip, outro] = template.sections;

    expect(excerpt.global.transition).toEqual(template.global.transition);
    expect(excerpt.global.music).toEqual(template.global.music);
    expect(excerpt.global.audio).toEqual(template.global.audio);
    expect(excerpt.global.watermark).toEqual(template.global.watermark);
    expect(Object.keys(excerpt.global.fields)).toEqual(Object.keys(template.global.fields));
    expect(excerpt.sections.map((section) => section.options.musicVolume)).toEqual([
      intro.options.musicVolume,
      clip.options.musicVolume,
      outro.options.musicVolume,
    ]);
    expect(excerpt.sections[0].options.duration).toBe(intro.options.duration);
    expect(excerpt.sections[2].options.duration).toBe(outro.options.duration);
    const subtitles = (section: unknown) => (section as { subtitles: { cues: unknown; style: string } }).subtitles;

    expect(subtitles(excerpt.sections[1]).cues).toEqual(subtitles(clip).cues);
    expect(subtitles(excerpt.sections[1]).style).toBe(subtitles(clip).style);
  });
});

describe('the excerpt’s layout', () => {
  it('keeps every line short enough to read without wrapping in the panel', () => {
    for (const text of LINES) expect(text.length, text).toBeLessThanOrEqual(60);
  });
});

describe('litLines', () => {
  it('lights at least one line on every beat, all of them in the file', () => {
    for (const beat of BEATS) {
      expect(litLines(beat).length, beat).toBeGreaterThan(0);
      for (const index of litLines(beat)) expect(LINES[index], beat).toBeDefined();
    }
  });

  it('lights each input where it is declared and where it fills a slot', () => {
    const lit = (beat: (typeof BEATS)[number]) => litLines(beat).map((index) => LINES[index]);

    expect(lit('clip').join('\n')).toMatch(/"clip": \{ "type"/);
    expect(lit('clip').join('\n')).toContain('{{ clip }}');
    expect(lit('name').every((text) => text.includes('name'))).toBe(true);
    expect(lit('accent').filter((text) => text.includes('{{ accent }}'))).toHaveLength(3);
  });

  it('lights the transition, the music lines and the two cards on their own beats', () => {
    expect(litLines('transition').map((index) => LINES[index])).toEqual([expect.stringContaining('"transition"')]);
    expect(
      litLines('music')
        .map((index) => LINES[index])
        .join('\n')
    ).toMatch(/"music"[\s\S]*"ducking": true[\s\S]*musicVolume/);
    expect(
      litLines('intro')
        .map((index) => LINES[index])
        .join('\n')
    ).toContain('{{ show }}');
    expect(
      litLines('outro')
        .map((index) => LINES[index])
        .join('\n')
    ).toContain('"duration": 1.8');
    const logo = litLines('logo').map((index) => LINES[index]);

    expect(logo[0]).toContain('"watermark"');
    expect(logo.filter((text) => text.includes('open-clinic-mark.png'))).toHaveLength(3);
    expect(
      litLines('music')
        .map((index) => LINES[index])
        .join('\n')
    ).toMatch(/"subtitles"[\s\S]*\{\{ line \}\}/);
  });
});

describe('slotChips', () => {
  it('fills each slotted string of a line with a run’s values', () => {
    const subtitle = LINES.findIndex((text) => text.includes('{{ role }}, {{ show }}'));

    expect(slotChips(LINES[subtitle] ?? '', run1)).toEqual([{ text: 'Doctor, Health Minute' }]);
    expect(slotChips(LINES[subtitle] ?? '', run2)).toEqual([{ text: 'Host, Health Minute' }]);
  });

  it('prints the clip by its file name and paints the accent', () => {
    const clip = LINES.findIndex((text) => text.includes('{{ clip }}'));
    const intro = LINES.findIndex((text) => text.includes('"headline": { "en": "{{ show }}" }'));
    const accent = LINES.findIndex((text, index) => index > intro && text.includes('{{ accent }}'));

    expect(slotChips(LINES[clip] ?? '', run1)).toEqual([{ text: 'doctor-office-clinic.mp4' }]);
    expect(slotChips(LINES[intro] ?? '', run3)).toEqual([{ text: 'Health Minute' }]);
    expect(slotChips(LINES[accent] ?? '', run3)).toEqual([{ text: '#FFF685', swatch: '#FFF685' }]);
  });

  it('prints what the speaker says on the subtitle cue', () => {
    const cue = LINES.findIndex((text) => text.includes('{{ line }}'));

    expect(slotChips(LINES[cue] ?? '', run1)).toEqual([{ text: "Hi, I'm Mai Tran. Welcome to Open Clinic." }]);
  });

  it('gives a line without a slot no chip', () => {
    expect(slotChips(line(1), run1)).toEqual([]);
  });
});

describe('musicLevel', () => {
  it('reads the level a line sets, and none for a line that sets none', () => {
    const levels = LINES.map(musicLevel).filter((level) => level !== null);

    expect(levels).toEqual([1, 1, 0.25, 1]);
    expect(musicLevel('"type": "video",')).toBeNull();
  });
});

describe('densestSpan', () => {
  const row = (line: number, weight = 1) => ({ top: line * 20, bottom: line * 20 + 20, weight });

  it('keeps every lit row when they all fit the panel', () => {
    expect(densestSpan([row(3), row(4), row(9)], 200)).toEqual({ first: 0, last: 2 });
  });

  it('picks the stretch of the panel that holds the most lit rows', () => {
    expect(densestSpan([row(3), row(30), row(31), row(32), row(60)], 100)).toEqual({ first: 1, last: 3 });
  });

  it('counts a slot row for more than a declaration', () => {
    expect(densestSpan([row(15), row(43, 3)], 100)).toEqual({ first: 1, last: 1 });
  });

  it('breaks a tie towards the earlier rows, the way the file reads', () => {
    expect(densestSpan([row(16), row(17), row(44, 2)], 100)).toEqual({ first: 0, last: 1 });
  });

  it('shows the head of a block taller than the panel', () => {
    expect(densestSpan([row(1), row(2), row(3), row(4)], 50)).toEqual({ first: 0, last: 1 });
  });

  it('has nothing to span without rows', () => {
    expect(densestSpan([], 100)).toBeNull();
  });
});
