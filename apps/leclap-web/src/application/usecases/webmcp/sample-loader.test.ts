import { describe, expect, it } from 'vitest';
import { listSamples } from 'ffmpeg-video-composer/src/samples.ts';
import { openable, sampleCheck } from './sample-loader';

describe('samples the builder can hold', () => {
  const summary = (id: string) => {
    const found = listSamples().find((sample) => sample.id === id);

    if (!found) throw new Error(`no sample ${id}`);

    return found;
  };

  it('opens a native showcase sample', () => {
    expect(openable(summary('web-app-promo'))).toBe(true);
  });

  it('does not open a template packaged only to be rendered from a content file', async () => {
    expect(openable(summary('evidence'))).toBe(false);
    expect(openable(summary('evidence-dark'))).toBe(false);
    expect(await sampleCheck('evidence')).toMatchObject({ isError: true });
  });

  it('says why a content-file template cannot open, not that it uses registered effects', async () => {
    const result = await sampleCheck('evidence');
    const text = JSON.stringify(result);

    expect(text).toContain('builder_unsupported_section');
    expect(text).not.toContain('registered effects');
    expect(text).toContain('content file');
  });
});
