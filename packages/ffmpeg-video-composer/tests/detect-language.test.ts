import { describe, expect, it, vi } from 'vitest';
import { agreedLanguage, detectionWindows } from '@/core/footage/detection-window';
import { listenForLanguage, parseDetectedLanguage } from '@/services/transcribe-node/detect-language-node';

function clip(...parts: Array<[seconds: number, level: number]>): number[] {
  return parts.flatMap(([seconds, level]) => Array.from({ length: seconds * 100 }, () => level));
}

describe('detectionWindows', () => {
  it('starts at the middle of the speech, past a silent opening', () => {
    expect(detectionWindows(clip([40, -80], [120, -20]))).toEqual([85, 130, 40]);
  });

  it('listens once to a short clip, from its first sound', () => {
    expect(detectionWindows(clip([2, -80], [10, -20]))).toEqual([2]);
  });

  it('leaves out the windows that are mostly quiet, and hears nothing in silence', () => {
    expect(detectionWindows(clip([1, -20], [99, -80], [60, -20]))).toEqual([130]);
    expect(detectionWindows(clip([10, -120]))).toEqual([]);
  });
});

describe('agreedLanguage', () => {
  it('keeps the language most windows agree on, its confidence averaged over all of them', () => {
    const heard = [
      { language: 'fr', confidence: 0.6 },
      { language: 'en', confidence: 0.5 },
      { language: 'fr', confidence: 0.6 },
    ];

    expect(agreedLanguage(heard)).toEqual({ language: 'fr', confidence: 0.4 });
    expect(agreedLanguage([])).toBeNull();
  });
});

describe('listenForLanguage', () => {
  it('stops at the first sure window', async () => {
    const listen = vi.fn(async (start: number) => ({ language: start === 20 ? 'fr' : 'en', confidence: start / 21 }));

    expect(await listenForLanguage([10, 20, 30], listen)).toMatchObject({ language: 'fr' });
    expect(listen).toHaveBeenCalledTimes(2);
  });
});

describe('parseDetectedLanguage', () => {
  it('reads the language and its probability from the log of whisper-cli', () => {
    const log = 'whisper_full_with_state: auto-detected language: fr (p = 0.987601)\n';

    expect(parseDetectedLanguage(log)).toEqual({ language: 'fr', confidence: 0.987601 });
    expect(parseDetectedLanguage('failed')).toBeNull();
  });
});
