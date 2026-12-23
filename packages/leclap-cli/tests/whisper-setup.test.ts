import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WhisperGap } from 'ffmpeg-video-composer';
import { requireWhisper, settleWhisper, type WhisperSetupDeps } from '../src/whisper-setup';

// Every process is faked at its boundary: nothing here installs or downloads.

const NEED = { model: 'small', words: true } as const;
const BASE = { model: 'small', megabytes: 488, how: 'How to.' } as const;
const PROGRAM: WhisperGap = { ...BASE, code: 'transcriber_unavailable', part: 'program', what: 'Whisper not found' };
const MODEL: WhisperGap = {
  ...BASE,
  code: 'whisper_model_missing',
  part: 'model',
  what: 'Whisper small model not found',
};
const WITHOUT = 'cut the silences, keep the hesitations';

interface Question {
  message: string;
  options: Array<{ value: string; label: string }>;
  initialValue?: string;
}

/** A terminal that answers `picks` in order, on a machine where `gaps` are found in order. */
function machine(gaps: Array<WhisperGap | null>, picks: string[], given: { brew?: boolean; installs?: boolean } = {}) {
  const { brew = true, installs = true } = given;
  const questions: Question[] = [];
  const show = vi.fn(async () => installs);
  const deps: Partial<WhisperSetupDeps> = {
    find: async () => (gaps.length > 1 ? gaps.shift()! : gaps[0]),
    answers: async (binary) => (binary === 'brew' ? brew : installs),
    show,
    interactive: true,
    print: vi.fn(),
    load: async () => ({
      select: async (question) => {
        questions.push(question as Question);

        return picks.shift();
      },
      text: async () => '',
      confirm: async () => false,
      isCancel: (value) => value === undefined,
    }),
  };

  return { deps, show, questions };
}

beforeEach(() => {
  vi.stubEnv('LECLAP_WHISPER_DOWNLOAD', undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('settleWhisper', () => {
  it('asks nothing when Whisper is there', async () => {
    const { deps, questions } = machine([null], []);

    expect(await settleWhisper({ need: NEED }, deps)).toBeNull();
    expect(questions).toEqual([]);
  });

  it.each([{ interactive: false }, { machine: true }])('never asks nor installs with %o', async (state) => {
    const { deps, questions, show } = machine([PROGRAM], ['install']);

    expect(await settleWhisper({ need: NEED, ...state }, { ...deps, ...state })).toBe(PROGRAM);
    expect(questions).toEqual([]);
    expect(show).not.toHaveBeenCalled();
  });

  it('installs with Homebrew, then asks for the model apart, and goes on', async () => {
    const { deps, questions, show } = machine([PROGRAM, MODEL], ['install', 'install']);

    expect(await settleWhisper({ need: NEED, without: WITHOUT }, deps)).toBeNull();
    expect(show).toHaveBeenCalledExactlyOnceWith('brew', ['install', 'whisper.cpp']);
    expect(questions).toHaveLength(2);
    expect(questions[0].options[0].label).toBe('Install it: brew install whisper.cpp');
    expect(questions[1].options[0].label).toContain('488 MB');
    expect(process.env.LECLAP_WHISPER_DOWNLOAD).toBe('1');
  });

  it('never takes the program for a yes to the model', async () => {
    const { deps } = machine([PROGRAM, MODEL], ['install', 'without']);

    expect(await settleWhisper({ need: NEED, without: WITHOUT }, deps)).toBe(MODEL);
    expect(process.env.LECLAP_WHISPER_DOWNLOAD).toBeUndefined();
  });

  it('proposes to go on without it by default, or to stop when the command cannot', async () => {
    const able = machine([PROGRAM], ['without']);
    const unable = machine([PROGRAM], ['stop']);

    await settleWhisper({ need: NEED, without: WITHOUT }, able.deps);
    await expect(settleWhisper({ need: NEED }, unable.deps)).rejects.toThrow('stopped: nothing was written');
    expect(able.questions[0].initialValue).toBe('without');
    expect(unable.questions[0].initialValue).toBe('stop');
    expect(unable.questions[0].options.map(({ value }) => value)).toEqual(['install', 'stop']);
  });

  it('stops when the question is cancelled', async () => {
    const { deps, show } = machine([PROGRAM], []);

    await expect(settleWhisper({ need: NEED, without: WITHOUT }, deps)).rejects.toThrow('stopped');
    expect(show).not.toHaveBeenCalled();
  });

  it('falls back when the install fails', async () => {
    const { deps } = machine([PROGRAM], ['install'], { installs: false });

    expect(await settleWhisper({ need: NEED, without: WITHOUT }, deps)).toBe(PROGRAM);
    expect(deps.print).toHaveBeenCalledWith(expect.stringContaining('did not leave a whisper-cli that runs'));
  });

  it('asks nothing it cannot do: no Homebrew, no offer', async () => {
    const { deps, questions } = machine([PROGRAM], ['install'], { brew: false });

    expect(await settleWhisper({ need: NEED, without: WITHOUT }, deps)).toBe(PROGRAM);
    expect(questions).toEqual([]);
  });
});

describe('requireWhisper', () => {
  it('says what is missing and how to get it', async () => {
    const { deps } = machine([PROGRAM], [], { brew: false });

    await expect(requireWhisper({ need: NEED }, deps)).rejects.toThrow(
      'transcriber_unavailable: Whisper not found. How to.'
    );
  });
});
