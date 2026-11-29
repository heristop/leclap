import { describe, expect, it } from 'vitest';
import { parsePosterFlag, posterFlagFromArgs, posterPathFor, settlePoster } from '../src/poster';

describe('parsePosterFlag', () => {
  it.each([
    [undefined, { enabled: false }],
    [false, { enabled: false }],
    [true, { enabled: true }],
    ['', { enabled: true }],
    ['2.5', { enabled: true, at: 2.5 }],
    ['0:03', { enabled: true, at: 3 }],
    ['1:02.5', { enabled: true, at: 62.5 }],
    ['0', { enabled: true, at: 0 }],
  ])('parses --poster %s', (raw, expected) => {
    expect(parsePosterFlag(raw)).toEqual(expected);
  });

  it('rejects a negative time', () => {
    expect(() => parsePosterFlag('-1')).toThrow(/--poster/);
  });

  it('rejects text that is not a time', () => {
    expect(() => parsePosterFlag('soon')).toThrow(/--poster/);
    expect(() => parsePosterFlag('1:75')).toThrow(/--poster/);
  });
});

describe('posterPathFor', () => {
  it('names the poster next to the output', () => {
    expect(posterPathFor('out/a.mp4')).toBe('out/a.webp');
    expect(posterPathFor('/tmp/run.v2.mp4')).toBe('/tmp/run.v2.webp');
    expect(posterPathFor('noext')).toBe('noext.webp');
  });
});

describe('posterFlagFromArgs', () => {
  const none = () => false;

  it.each([
    [['render', 't.json'], false, undefined],
    [['render', 't.json', '--poster'], true, true],
    [['render', 't.json', '--poster', '--json'], true, true],
    [['render', 't.json', '--poster=0:03', '--json'], true, '0:03'],
    [['render', '--poster', '3d-intro.json'], true, true],
    [['render', '--poster=false', 't.json'], true, 'false'],
  ])('reads %j', (raw, parsed, expected) => {
    expect(posterFlagFromArgs(raw, parsed, none)).toBe(expected);
  });

  it('fails fast on a time after a bare --poster instead of guessing', () => {
    expect(() => posterFlagFromArgs(['render', '--poster', '2.5', 't.json'], true, none)).toThrow(
      'use --poster=2.5 to set the poster time'
    );
    expect(() => posterFlagFromArgs(['render', 't.json', '--poster', '0:03'], true, none)).toThrow(/--poster=0:03/);
  });

  it('keeps a numeric file name after --poster as the template', () => {
    expect(posterFlagFromArgs(['render', '--poster', '2024'], true, (file) => file === '2024')).toBe(true);
  });

  it('turns --poster=false off and --poster=0:03 into 3 seconds', () => {
    expect(parsePosterFlag(posterFlagFromArgs(['--poster=false'], true, none))).toEqual({ enabled: false });
    expect(parsePosterFlag(posterFlagFromArgs(['--poster=0:03'], true, none))).toEqual({ enabled: true, at: 3 });
  });
});

describe('settlePoster', () => {
  const outcome = { path: 'a.webp', at: 1, sha256: 'x', warnings: [] };

  it('writes the manifest with the poster entry', async () => {
    const written: unknown[] = [];

    await settlePoster(
      async () => outcome,
      { id: 1 },
      (manifest) => written.push(manifest)
    );

    expect(written).toEqual([{ id: 1, poster: { path: 'a.webp', at: 1, sha256: 'x' } }]);
  });

  it('still writes the manifest, without a poster entry, when the poster fails', async () => {
    const written: unknown[] = [];

    await expect(
      settlePoster(
        async () => {
          throw new Error('no libwebp');
        },
        { id: 1 },
        (manifest) => written.push(manifest)
      )
    ).rejects.toThrow('no libwebp');
    expect(written).toEqual([{ id: 1 }]);
  });
});
