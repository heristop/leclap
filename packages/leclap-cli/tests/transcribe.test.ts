import { stripVTControlCharacters } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatFillerPins, formatFillers, formatPins, transcribe } from '../src/commands/transcribe';

const transcribeMediaFileMock = vi.fn();
const transcribeTemplateMock = vi.fn();
const findFillersMock = vi.fn();
const detectMock = vi.fn();
const gapMock = vi.fn();
const needsMock = vi.fn();
const autotrimMock = vi.fn();
const files = new Map<string, string>();

vi.mock('ffmpeg-video-composer', () => ({
  transcribeMediaFile: (...args: unknown[]) => transcribeMediaFileMock(...args),
  transcribeTemplate: (...args: unknown[]) => transcribeTemplateMock(...args),
  transcriptSrt: (words: Array<{ text: string }>) =>
    `1\n00:00:00,000 --> 00:00:01,000\n${words.map((w) => w.text).join(' ')}\n`,
  FILLER_LANGUAGES: ['en', 'fr'],
  fillerLanguage: (tag: string) => (['en', 'fr'].includes(tag.slice(0, 2)) ? tag.slice(0, 2) : null),
  detectSpokenLanguage: (...args: unknown[]) => detectMock(...args),
  findWhisperGap: (...args: unknown[]) => gapMock(...args),
  whisperNeeds: (...args: unknown[]) => needsMock(...args),
  findFillers: (...args: unknown[]) => findFillersMock(...args),
}));

vi.mock('../src/autotrim.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  autotrimVideo: (...args: unknown[]) => autotrimMock(...args),
}));

vi.mock('node:fs/promises', () => ({
  default: {
    stat: vi.fn(async (file: string) => {
      if (file.includes('missing')) throw new Error(`ENOENT: no such file, stat ${file}`);

      return { isFile: () => true };
    }),
    readFile: vi.fn(async (file: string) => files.get(file) ?? ''),
    writeFile: vi.fn(async (file: string, data: string) => {
      files.set(file, data);
    }),
  },
}));

const TRANSCRIPT = {
  engine: 'whisper.cpp',
  model: 'base',
  language: 'en',
  words: [
    { text: 'Hello', start: 0.5, end: 0.9, confidence: 0.9 },
    { text: 'world.', start: 1, end: 1.4, confidence: 0.8 },
  ],
};

const PIN = {
  section: 'talk',
  words: 2,
  record: { from: 'talk', engine: 'whisper.cpp', model: 'base', language: 'en', digest: 'sha256:a', confidence: 0.85 },
};

const plain = (s: string): string => stripVTControlCharacters(s);

let stdout: string[];
let stderr: string[];

beforeEach(() => {
  stdout = [];
  stderr = [];
  files.clear();
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout.push(String(chunk));

    return true;
  });
  vi.spyOn(console, 'log').mockImplementation((line) => stdout.push(String(line)));
  vi.spyOn(console, 'error').mockImplementation((line) => stderr.push(String(line)));
  transcribeMediaFileMock.mockReset();
  transcribeTemplateMock.mockReset();
  findFillersMock.mockReset();
  detectMock.mockReset();
  gapMock.mockReset().mockResolvedValue(null);
  needsMock.mockReset().mockReturnValue([]);
  autotrimMock.mockReset().mockResolvedValue({ lines: ['trimmed'] });
  process.exitCode = undefined;
  delete process.env.LECLAP_WHISPER_DOWNLOAD;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  delete process.env.LECLAP_WHISPER_DOWNLOAD;
});

async function run(args: Record<string, unknown>): Promise<void> {
  await (transcribe.run as (ctx: { args: Record<string, unknown>; rawArgs: string[] }) => Promise<void>)({
    args,
    rawArgs: (args.rawArgs as string[] | undefined) ?? [],
  });
}

describe('leclap transcribe <media>', () => {
  it('prints the words, language and SRT as JSON', async () => {
    transcribeMediaFileMock.mockResolvedValue(TRANSCRIPT);

    await run({ input: 'talk.m4a', json: true, language: 'en', model: 'tiny', downloadModel: true });

    const out = JSON.parse(stdout.join(''));

    expect(out).toMatchObject({ language: 'en', engine: 'whisper.cpp', words: TRANSCRIPT.words, confidence: 0.85 });
    expect(out.srt).toContain('Hello world.');
    expect(transcribeMediaFileMock).toHaveBeenCalledWith('talk.m4a', { language: 'en', model: 'tiny', download: true });
  });

  it('prints plain SRT', async () => {
    transcribeMediaFileMock.mockResolvedValue(TRANSCRIPT);

    await run({ input: 'talk.m4a', srt: true });

    expect(stdout.join('')).toBe('1\n00:00:00,000 --> 00:00:01,000\nHello world.\n');
  });

  it('rejects an unknown model and a missing file', async () => {
    await run({ input: 'talk.m4a', model: 'huge' });
    expect(process.exitCode).toBe(1);
    expect(plain(stderr.join('\n'))).toContain('--model');

    process.exitCode = undefined;
    await run({ input: 'missing.m4a' });
    expect(process.exitCode).toBe(1);
    expect(transcribeMediaFileMock).not.toHaveBeenCalled();
  });

  it('surfaces the transcriber install hint', async () => {
    transcribeMediaFileMock.mockRejectedValue(new Error('transcriber_unavailable: no whisper.cpp found'));

    await run({ input: 'talk.m4a' });

    expect(process.exitCode).toBe(1);
    expect(plain(stderr.join('\n'))).toContain('transcriber_unavailable');
  });
});

describe('leclap transcribe <media> --fillers', () => {
  const FR = {
    engine: 'whisper.cpp',
    model: 'base',
    language: 'fr',
    words: [
      { text: 'Alors,', start: 0, end: 0.3, confidence: 0.9 },
      { text: 'euh,', start: 0.4, end: 0.7, confidence: 0.8 },
      { text: 'euh.', start: 1, end: 1.2, confidence: 0.2 },
    ],
  };
  const FOUND = {
    fillers: [{ text: 'euh,', start: 0.4, end: 0.7, confidence: 0.8 }],
    skipped: [{ text: 'euh.', start: 1, end: 1.2, confidence: 0.2 }],
  };

  it('runs a prompted transcription in that language and lists the hesitations found', async () => {
    transcribeMediaFileMock.mockResolvedValue(FR);
    findFillersMock.mockReturnValue(FOUND);

    await run({ input: 'take.m4a', fillers: 'fr', model: 'tiny' });

    expect(transcribeMediaFileMock).toHaveBeenCalledWith('take.m4a', {
      language: 'fr',
      hesitations: 'fr',
      model: 'tiny',
    });
    expect(findFillersMock).toHaveBeenCalledWith(FR.words, { language: 'fr' });

    const text = plain(stdout.join('\n'));

    expect(text).toContain('1 hesitation found');
    expect(text).toContain('euh,  0.40 → 0.70 s  confidence 0.80');
    expect(text).toContain('euh.  1.00 → 1.20 s  confidence 0.20');
    expect(text).toMatch(/nothing is cut/i);
    expect(process.exitCode).toBeUndefined();
  });

  it('keeps an explicit --language for the transcription', async () => {
    transcribeMediaFileMock.mockResolvedValue(FR);
    findFillersMock.mockReturnValue({ fillers: [], skipped: [] });

    await run({ input: 'take.m4a', fillers: 'fr', language: 'fr-CA' });

    expect(transcribeMediaFileMock).toHaveBeenCalledWith('take.m4a', { language: 'fr-CA', hesitations: 'fr' });
  });

  it('detects the language of a bare --fillers and says which', async () => {
    transcribeMediaFileMock.mockResolvedValue(FR);
    findFillersMock.mockReturnValue(FOUND);
    detectMock.mockResolvedValue({ language: 'fr', confidence: 0.97 });

    await run({ input: 'take.m4a', fillers: 'auto' });

    expect(transcribeMediaFileMock).toHaveBeenCalledWith('take.m4a', { language: 'fr', hesitations: 'fr' });
    expect(plain(stderr.join('\n'))).toContain('language detected: fr (confidence 0.97)');
    expect(process.exitCode).toBeUndefined();
  });

  it.each([
    [{ language: 'fr', confidence: 0.3 }, 'could not be told'],
    [null, 'could not be told'],
    [{ language: 'ja', confidence: 0.99 }, 'the speech is in "ja"'],
  ])('lists nothing when the detection gives %j, and says why', async (detected, message) => {
    detectMock.mockResolvedValue(detected);

    await run({ input: 'take.m4a', fillers: 'auto' });

    expect(process.exitCode).toBe(1);
    expect(plain(stderr.join('\n'))).toContain(message);
    expect(transcribeMediaFileMock).not.toHaveBeenCalled();
  });

  it('adds the hesitations and the skipped ones to --json', async () => {
    transcribeMediaFileMock.mockResolvedValue(FR);
    findFillersMock.mockReturnValue(FOUND);

    await run({ input: 'take.m4a', fillers: 'fr', json: true });

    expect(JSON.parse(stdout.join(''))).toMatchObject({ language: 'fr', words: FR.words, ...FOUND });
  });

  it('rejects a language without a lexicon, and a template', async () => {
    await run({ input: 'take.m4a', fillers: 'ja' });
    expect(process.exitCode).toBe(1);
    expect(plain(stderr.join('\n'))).toContain('knows no hesitation in "ja": use one of en, fr');

    process.exitCode = undefined;
    await run({ input: '/work/promo.json', fillers: 'fr' });
    expect(process.exitCode).toBe(1);
    expect(plain(stderr.join('\n'))).toContain('--fillers reads a media file');
    expect(transcribeMediaFileMock).not.toHaveBeenCalled();
    expect(transcribeTemplateMock).not.toHaveBeenCalled();
  });
});

describe('formatFillers', () => {
  it('says when the take has no hesitation', () => {
    expect(plain(formatFillers({ fillers: [], skipped: [] }).join('\n'))).toContain('no hesitation found');
  });
});

describe('leclap transcribe <template>', () => {
  const template = { sections: [{ name: 'talk', type: 'video', subtitles: { transcribe: {} } }] };
  const pinned = { sections: [{ name: 'talk', type: 'video', subtitles: { words: TRANSCRIPT.words } }] };

  it('pins the template in place, with the clip bindings and section filter', async () => {
    files.set('/work/promo.json', JSON.stringify(template));
    transcribeTemplateMock.mockResolvedValue({
      descriptor: pinned,
      pins: [PIN],
      stale: [],
      fillers: {},
      fillerWarnings: [],
    });

    await run({
      input: '/work/promo.json',
      section: 'talk',
      assets: '/work/assets',
      downloadModel: true,
      rawArgs: ['/work/promo.json', '--video', 'talk=/clips/talk.mov'],
    });

    expect(transcribeTemplateMock).toHaveBeenCalledWith(template, {
      assetsDir: '/work/assets',
      userVideoPaths: { talk: '/clips/talk.mov' },
      sections: ['talk'],
      force: false,
      // The CLI stamps the pin's time; the engine's render path never reads the clock.
      now: expect.any(Function),
    });
    expect(process.env.LECLAP_WHISPER_DOWNLOAD).toBe('1');
    expect(JSON.parse(files.get('/work/promo.json') as string)).toEqual(pinned);
    expect(plain(stdout.join('\n'))).toContain('talk: pinned 2 words');
  });

  it('writes to --out, or prints with --json', async () => {
    files.set('/work/promo.json', JSON.stringify(template));
    transcribeTemplateMock.mockResolvedValue({
      descriptor: pinned,
      pins: [PIN],
      stale: [],
      fillers: {},
      fillerWarnings: [],
    });

    await run({ input: '/work/promo.json', out: '/work/pinned.json' });
    expect(JSON.parse(files.get('/work/pinned.json') as string)).toEqual(pinned);

    stdout.length = 0;
    await run({ input: '/work/promo.json', json: true });
    expect(JSON.parse(stdout.join(''))).toEqual(pinned);
  });

  it('reports stale pins and leaves the file alone when nothing was pinned', async () => {
    files.set('/work/promo.json', JSON.stringify(pinned));
    transcribeTemplateMock.mockResolvedValue({
      descriptor: pinned,
      pins: [],
      fillers: {},
      fillerWarnings: [],
      stale: [{ code: 'transcript_stale', message: 'Section "talk": stale', hint: 'Re-transcribe with --force' }],
    });

    await run({ input: '/work/promo.json' });

    const text = plain(stdout.join('\n'));

    expect(text).toContain('transcript_stale');
    expect(text).toContain('nothing to transcribe');
  });
});

describe('formatFillerPins', () => {
  const record = {
    from: 'take',
    engine: 'whisper.cpp',
    model: 'base',
    language: 'fr',
    digest: 'sha256:x',
    params: 'fnv1a:0',
    cuts: [
      [1, 1.4],
      [3, 3.5],
    ] as Array<[number, number]>,
    protect: [] as Array<[number, number]>,
    dropped: 1,
  };

  it('tells how many fillers were cut and for how long', () => {
    expect(plain(formatFillerPins({ take: record }).join('\n'))).toContain(
      'take: 2 fillers cut (0.9 s, 1 hint left alone; whisper.cpp base, fr), pinned in meta.resolved.fillers'
    );
  });

  it('writes the template when only hesitation cuts were pinned', async () => {
    files.set('/work/promo.json', JSON.stringify({ sections: [] }));
    transcribeTemplateMock.mockResolvedValue({
      descriptor: { sections: [], meta: { resolved: { fillers: { take: record } } } },
      pins: [],
      stale: [],
      fillers: { take: record },
      fillerWarnings: [],
    });

    await run({ input: '/work/promo.json' });

    expect(JSON.parse(files.get('/work/promo.json') as string).meta.resolved.fillers.take.cuts).toHaveLength(2);
    expect(plain(stdout.join('\n'))).toContain('2 fillers cut');
  });
});

describe('formatPins', () => {
  it('names the engine, language and confidence of each pin', () => {
    expect(plain(formatPins([PIN]).join('\n'))).toContain(
      'talk: pinned 2 words (whisper.cpp base, en, confidence 0.85)'
    );
  });
});

describe('transcribe without Whisper', () => {
  const gap = {
    code: 'transcriber_unavailable',
    part: 'program',
    model: 'small',
    megabytes: 488,
    what: 'Whisper not found',
    how: 'Install whisper.cpp.',
  };

  async function run(args: Record<string, unknown>): Promise<void> {
    gapMock.mockResolvedValue(gap);
    await transcribe.run?.({ args, rawArgs: [] } as never);
  }

  it('cuts the silences, keeps the hesitations, and says so', async () => {
    await run({ input: 'talk.mp4', autotrim: true, fillers: 'auto' });

    expect(autotrimMock).toHaveBeenCalledWith(expect.objectContaining({ hesitations: false, keepPauses: false }));
    expect(plain(stderr.join('\n'))).toContain('Whisper not found: silences cut, hesitations kept');
    expect(plain(stderr.join('\n'))).toContain('Install whisper.cpp.');
    expect(process.exitCode).toBeUndefined();
  });

  it('writes no video when there is nothing left to cut', async () => {
    await run({ input: 'talk.mp4', autotrim: true, fillers: 'auto', keepPauses: true });

    expect(autotrimMock).not.toHaveBeenCalled();
    expect(plain(stderr.join('\n'))).toContain('Whisper not found: nothing to cut.');
    expect(process.exitCode).toBe(1);
  });

  it('never looks for Whisper when only the silences go', async () => {
    await run({ input: 'talk.mp4', autotrim: true });

    expect(gapMock).not.toHaveBeenCalled();
    expect(autotrimMock).toHaveBeenCalled();
  });

  it.each([{ fillers: 'auto' }, {}, { json: true }])('fails before any slow work with %o', async (flags) => {
    await run({ input: 'talk.mp4', ...flags });

    expect(transcribeMediaFileMock).not.toHaveBeenCalled();
    expect(plain(stderr.join('\n'))).toContain('transcriber_unavailable: Whisper not found. Install whisper.cpp.');
    expect(process.exitCode).toBe(1);
  });

  it('pins no template by halves', async () => {
    files.set('talk.json', '{"sections":[]}');
    needsMock.mockReturnValue([{ model: 'small', words: true, optional: true }]);
    await run({ input: 'talk.json' });

    expect(transcribeTemplateMock).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });
});
