import { describe, expect, it } from 'vitest';
import { autotrimFrame, autotrimOption, autotrimOutput, formatAutotrim, parseAutotrim } from '../src/autotrim';

describe('parseAutotrim', () => {
  const on = { input: 'talk.mp4', autotrim: true };

  it('cuts silences alone, without a language', () => {
    expect(parseAutotrim(on)).toEqual({ hesitations: false, keepPauses: false });
  });

  it('cuts silences and hesitations with --fillers, hesitations only with --keep-pauses', () => {
    const french = { hesitations: true, language: 'fr' };

    expect(parseAutotrim({ ...on, fillers: 'fr' })).toEqual({ ...french, keepPauses: false });
    expect(parseAutotrim({ ...on, fillers: 'fr', keepPauses: true })).toEqual({ ...french, keepPauses: true });
  });

  it('leaves the language to the detection with a bare --fillers, unless --language names it', () => {
    expect(parseAutotrim({ ...on, fillers: 'auto' })).toEqual({ hesitations: true, keepPauses: false });
    expect(parseAutotrim({ ...on, fillers: 'auto', language: 'fr' })).toMatchObject({ language: 'fr' });
  });

  it('refuses --keep-pauses when nothing would be cut', () => {
    expect(() => parseAutotrim({ ...on, keepPauses: true })).toThrow(/leaves nothing to cut: add --fillers/);
    expect(() => parseAutotrim({ input: 'talk.mp4', fillers: 'fr', keepPauses: true })).toThrow(/goes with --autotrim/);
  });

  it('refuses a template: it trims a video', () => {
    expect(() => parseAutotrim({ input: 'promo.json', autotrim: true })).toThrow(/trims a video, not a template/);
  });

  it('refuses --srt and --json, which print instead of writing a video', () => {
    expect(() => parseAutotrim({ ...on, srt: true })).toThrow(/--srt/);
    expect(() => parseAutotrim({ ...on, json: true })).toThrow(/--json/);
  });

  it('is off without --autotrim', () => {
    expect(parseAutotrim({ input: 'talk.mp4', fillers: 'fr' })).toBeUndefined();
  });
});

describe('autotrimOutput', () => {
  it('writes an MP4 next to the input, whatever the input is', () => {
    expect(autotrimOutput('/clips/talk.mp4')).toBe('/clips/talk.trimmed.mp4');
    expect(autotrimOutput('/clips/Take 2.webm')).toBe('/clips/Take 2.trimmed.mp4');
  });

  it('takes --out as given', () => {
    expect(autotrimOutput('/clips/talk.mp4', '/out/clean.mp4')).toBe('/out/clean.mp4');
  });
});

describe('autotrimOption', () => {
  it('turns each mode into its trimSilence option', () => {
    const silences = { edges: true, gaps: { threshold: -42 }, crossfade: true, dissolve: true };

    expect(autotrimOption({ hesitations: false, keepPauses: false }, -42)).toEqual(silences);
    expect(autotrimOption({ hesitations: true, keepPauses: false, language: 'fr', model: 'tiny' }, -42)).toEqual({
      ...silences,
      fillers: { language: 'fr', model: 'tiny' },
    });
    expect(autotrimOption({ hesitations: true, keepPauses: true, language: 'fr' }, null)).toEqual({
      edges: false,
      crossfade: true,
      dissolve: true,
      fillers: { language: 'fr' },
    });
    expect(autotrimOption({ hesitations: true, keepPauses: true }, null)).toMatchObject({ fillers: {} });
  });

  it('leaves every join a hard cut when asked', () => {
    expect(autotrimOption({ hesitations: false, keepPauses: false, hardCuts: true }, -42)).not.toHaveProperty(
      'dissolve'
    );
  });

  it('cuts no silence when the threshold cannot be found', () => {
    expect(autotrimOption({ hesitations: false, keepPauses: false }, null)).toBeUndefined();
    expect(autotrimOption({ hesitations: true, keepPauses: false, language: 'fr' }, null)).toMatchObject({
      edges: false,
    });
  });
});

describe('autotrimFrame', () => {
  const infos = { duration: 1, videoCodec: 'h264', audioCodec: 'aac', sampleRate: 48000 };
  const traits = {
    hdr: null,
    colorPrimaries: null,
    colorTransfer: null,
    bitDepth: 8,
    vfr: false,
    rotation: 90,
  };

  it('keeps the size and the frame rate of the clip, in even sides', () => {
    expect(autotrimFrame({ ...infos, width: 641, height: 360, frameRate: 25 })).toEqual({ scale: '640:360', fps: 25 });
  });

  it('turns a rotated phone clip the way it displays', () => {
    expect(autotrimFrame({ ...infos, width: 1920, height: 1080, traits })).toEqual({ scale: '1080:1920' });
  });

  it('has no frame for a file without picture', () => {
    expect(autotrimFrame({ ...infos, videoCodec: null })).toBeNull();
  });
});

describe('formatAutotrim', () => {
  const silences: Array<[number, number]> = [[4, 5.5]];
  const fillers: Array<[number, number]> = [
    [0.5, 0.75],
    [2, 2.5],
  ];
  const out = '/clips/talk.trimmed.mp4';

  it('counts silences and hesitations apart, then the total', () => {
    const lines = formatAutotrim(
      { silences, fillers, removed: 2.25 },
      { hesitations: true, language: 'fr', keepPauses: false },
      out
    );
    const text = lines.join('\n');

    expect(text).toContain('1 silence cut, 1.50 s');
    expect(text).toContain('4.00 → 5.50 s');
    expect(text).toContain('2 hesitations cut, 0.75 s');
    expect(text).toContain('0.50 → 0.75 s');
    expect(text).toContain('2.25 s removed in all');
    expect(text).toContain(out);
  });

  it('says nothing of what it was not asked to look at', () => {
    const quiet = formatAutotrim(
      { silences, fillers: [], removed: 1.5 },
      { hesitations: false, keepPauses: false },
      out
    ).join('\n');
    const spoken = formatAutotrim(
      { silences: [], fillers, removed: 0.75 },
      { hesitations: true, language: 'fr', keepPauses: true },
      out
    );

    expect(quiet).not.toContain('hesitation');
    expect(spoken.join('\n')).not.toContain('silence');
  });

  it('names what heard the hesitations, and the language it detected with its confidence', () => {
    const record = {
      from: 'take',
      engine: 'whisper.cpp',
      model: 'small',
      language: 'fr',
      languageConfidence: 0.976,
      digest: 'sha256:a',
      params: 'p',
      cuts: fillers,
      protect: [],
    };
    const lines = formatAutotrim(
      { silences: [], fillers, removed: 0.75, record },
      { hesitations: true, keepPauses: true },
      out
    );

    expect(lines[0]).toContain('hesitations heard by Whisper small');
    expect(lines[1]).toContain('language detected: fr (confidence 0.98)');
  });

  it('says so when there is nothing to cut', () => {
    const lines = formatAutotrim(
      { silences: [], fillers: [], removed: 0 },
      { hesitations: false, keepPauses: false },
      out
    );

    expect(lines.join('\n')).toContain('nothing to cut');
  });
});
