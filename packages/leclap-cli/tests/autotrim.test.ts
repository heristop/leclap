import { describe, expect, it } from 'vitest';
import { autotrimOutput, autotrimTemplate, formatAutotrim, parseAutotrim } from '../src/autotrim';

describe('parseAutotrim', () => {
  it('needs --fillers and names the flag', () => {
    expect(() => parseAutotrim({ input: 'talk.mp4', autotrim: true })).toThrow(/--autotrim needs --fillers <language>/);
  });

  it('refuses a template: it trims a video', () => {
    expect(() => parseAutotrim({ input: 'promo.json', autotrim: true, fillers: 'fr' })).toThrow(
      /--autotrim trims a video, not a template/
    );
  });

  it('refuses --srt and --json, which print instead of writing a video', () => {
    expect(() => parseAutotrim({ input: 'talk.mp4', autotrim: true, fillers: 'fr', srt: true })).toThrow(/--srt/);
    expect(() => parseAutotrim({ input: 'talk.mp4', autotrim: true, fillers: 'fr', json: true })).toThrow(/--json/);
  });

  it('returns the language when the flags are complete', () => {
    expect(parseAutotrim({ input: 'talk.mp4', autotrim: true, fillers: 'fr' })).toBe('fr');
  });

  it('is off without --autotrim', () => {
    expect(parseAutotrim({ input: 'talk.mp4', fillers: 'fr' })).toBeUndefined();
  });
});

describe('autotrimOutput', () => {
  it('writes next to the input as <name>.trimmed.<ext>', () => {
    expect(autotrimOutput('/clips/talk.mp4')).toBe('/clips/talk.trimmed.mp4');
    expect(autotrimOutput('/clips/Take 2.MOV')).toBe('/clips/Take 2.trimmed.MOV');
  });

  it('takes --out as given', () => {
    expect(autotrimOutput('/clips/talk.mp4', '/out/clean.mp4')).toBe('/out/clean.mp4');
  });
});

describe('autotrimTemplate', () => {
  it('is one footage section that cuts only the hesitations', () => {
    const template = autotrimTemplate({ language: 'fr', model: 'small', orientation: 'portrait' });

    expect(template.global).toMatchObject({ musicEnabled: false, orientation: 'portrait' });
    expect(template.sections).toEqual([
      {
        type: 'project_video',
        name: 'take',
        options: { trimSilence: { edges: false, fillers: { language: 'fr', model: 'small' } } },
      },
    ]);
  });

  it('leaves the model to the engine default when none is given', () => {
    const template = autotrimTemplate({ language: 'en', orientation: 'landscape' });

    expect(template.sections[0].options.trimSilence.fillers).toEqual({ language: 'en' });
  });
});

describe('formatAutotrim', () => {
  it('prints the count, the seconds removed and each cut', () => {
    const lines = formatAutotrim({
      cuts: [
        [0.5, 0.75],
        [2, 2.5],
      ],
      output: '/clips/talk.trimmed.mp4',
    }).join('\n');

    expect(lines).toContain('2 fillers cut, 0.75 s removed');
    expect(lines).toContain('0.50 → 0.75 s');
    expect(lines).toContain('2.00 → 2.50 s');
    expect(lines).toContain('/clips/talk.trimmed.mp4');
  });

  it('says so when there is nothing to cut', () => {
    expect(formatAutotrim({ cuts: [], output: '/clips/talk.trimmed.mp4' }).join('\n')).toContain('no filler cut');
  });
});
