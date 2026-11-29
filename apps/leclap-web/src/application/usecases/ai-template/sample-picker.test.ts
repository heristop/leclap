import { describe, expect, it } from 'vitest';
import { getSample } from 'ffmpeg-video-composer/src/samples.ts';
import { isSeedCandidate } from './sample-picker';

describe('isSeedCandidate', () => {
  it('takes a whole-video sample the browser can render', () => {
    expect(isSeedCandidate(getSample('drink-and-code'))).toBe(true);
  });

  it('refuses a sample that asks for a resolution the browser refuses', () => {
    expect(isSeedCandidate({ ...getSample('drink-and-code'), resolution: '4k' })).toBe(false);
  });
});
