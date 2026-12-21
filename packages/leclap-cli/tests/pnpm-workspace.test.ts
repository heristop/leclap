import { describe, expect, it } from 'vitest';
import { PnpmWorkspaceError, setAllowBuild } from '../src/pnpm-workspace';

const NAME = 'ffmpeg-static';

describe('setAllowBuild', () => {
  it('creates the file when there is none', () => {
    expect(setAllowBuild(undefined, NAME, false)).toEqual({
      text: 'allowBuilds:\n  ffmpeg-static: false\n',
      status: 'added',
    });
  });

  it('treats an empty file as no file', () => {
    expect(setAllowBuild('', NAME, false).text).toBe('allowBuilds:\n  ffmpeg-static: false\n');
  });

  it('appends the block to a file without allowBuilds, keeping every line', () => {
    const text = '# the workspace\npackages:\n  - "apps/*"\n';

    expect(setAllowBuild(text, NAME, false)).toEqual({
      text: `${text}allowBuilds:\n  ffmpeg-static: false\n`,
      status: 'added',
    });
  });

  it('adds the missing trailing newline before appending', () => {
    expect(setAllowBuild('packages:\n  - "apps/*"', NAME, false).text).toBe(
      'packages:\n  - "apps/*"\nallowBuilds:\n  ffmpeg-static: false\n'
    );
  });

  it('inserts the entry first under an existing allowBuilds, comments and other lines untouched', () => {
    const text =
      'packages:\n  - "apps/*"\n# approved builds\nallowBuilds:\n  esbuild: true # fast\n  sharp: false\nother: 1\n';

    expect(setAllowBuild(text, NAME, false)).toEqual({
      text: 'packages:\n  - "apps/*"\n# approved builds\nallowBuilds:\n  ffmpeg-static: false\n  esbuild: true # fast\n  sharp: false\nother: 1\n',
      status: 'added',
    });
  });

  it('uses the indentation of the existing children', () => {
    expect(setAllowBuild('allowBuilds:\n    esbuild: true\n', NAME, false).text).toBe(
      'allowBuilds:\n    ffmpeg-static: false\n    esbuild: true\n'
    );
    expect(setAllowBuild('allowBuilds:\n\tesbuild: true\n', NAME, false).text).toBe(
      'allowBuilds:\n\tffmpeg-static: false\n\tesbuild: true\n'
    );
  });

  it('indents with two spaces under an allowBuilds that has no children', () => {
    expect(setAllowBuild('allowBuilds:\nother: 1\n', NAME, false).text).toBe(
      'allowBuilds:\n  ffmpeg-static: false\nother: 1\n'
    );
    expect(setAllowBuild('allowBuilds:', NAME, false).text).toBe('allowBuilds:\n  ffmpeg-static: false');
  });

  it('keeps a comment after the allowBuilds key', () => {
    expect(setAllowBuild('allowBuilds: # builds\n  esbuild: true\n', NAME, false).text).toBe(
      'allowBuilds: # builds\n  ffmpeg-static: false\n  esbuild: true\n'
    );
  });

  it('keeps CRLF line endings', () => {
    expect(setAllowBuild('packages:\r\n  - a\r\n', NAME, false).text).toBe(
      'packages:\r\n  - a\r\nallowBuilds:\r\n  ffmpeg-static: false\r\n'
    );
    expect(setAllowBuild('allowBuilds:\r\n  esbuild: true\r\n', NAME, false).text).toBe(
      'allowBuilds:\r\n  ffmpeg-static: false\r\n  esbuild: true\r\n'
    );
  });

  it.each([
    ['true', 'allowBuilds:\n  ffmpeg-static: true\n'],
    ['false', 'allowBuilds:\n  esbuild: true\n  ffmpeg-static: false\n'],
    ['quoted', 'allowBuilds:\n  "ffmpeg-static": true\n'],
    ['single-quoted', "allowBuilds:\n  'ffmpeg-static': true\n"],
  ])('keeps the file as it is when ffmpeg-static is already listed (%s)', (_label, text) => {
    expect(setAllowBuild(text, NAME, false)).toEqual({ text, status: 'kept' });
  });

  it('does not take another package or another section for an entry', () => {
    expect(setAllowBuild('allowBuilds:\n  ffmpeg-static-extra: true\n', NAME, false).status).toBe('added');
    expect(
      setAllowBuild('overrides:\n  ffmpeg-static: 5.3.0\nallowBuilds:\n  esbuild: true\n', NAME, false).status
    ).toBe('added');
  });

  it('writes true when asked to allow', () => {
    expect(setAllowBuild(undefined, NAME, true).text).toBe('allowBuilds:\n  ffmpeg-static: true\n');
  });

  it('refuses an allowBuilds written as a flow mapping, writing nothing', () => {
    expect(() => setAllowBuild('allowBuilds: { esbuild: true }\n', NAME, false)).toThrow(PnpmWorkspaceError);
  });
});
