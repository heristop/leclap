import { describe, expect, it } from 'vitest';
import { silenceThreshold } from '@/core/footage/silence-threshold';

// 10 ms levels: loud speech at `speech` dBFS for 70% of the clip, softer speech, then room tone at `room`.
function take(speech: number, room: number): number[] {
  return [
    ...Array.from({ length: 700 }, () => speech),
    ...Array.from({ length: 100 }, () => speech - 8),
    ...Array.from({ length: 200 }, () => room),
  ];
}

describe('silenceThreshold', () => {
  it('follows the gain of the recording', () => {
    expect(silenceThreshold(take(-20, -60))).toBe(-36);
    expect(silenceThreshold(take(-40, -80))).toBe(-56);
  });

  it('stays above a loud room', () => {
    expect(silenceThreshold(take(-20, -47))).toBe(-31);
  });

  it('gives up when speech and room are too close, or when nothing is said', () => {
    expect(silenceThreshold(take(-20, -40))).toBeNull();
    expect(silenceThreshold(Array.from({ length: 100 }, () => -60))).toBeNull();
    expect(silenceThreshold([])).toBeNull();
  });
});
