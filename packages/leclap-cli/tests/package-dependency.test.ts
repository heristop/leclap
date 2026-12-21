import { describe, expect, it } from 'vitest';
import { addDevDependencies, PackageJsonError } from '../src/package-dependency';

const WANTED = { '@leclap/cli': '1.2.3' };

function pkg(indent: string | number, extra: Record<string, unknown> = {}, eof = '\n'): string {
  return `${JSON.stringify({ name: 'app', version: '1.0.0', scripts: { build: 'x' }, ...extra }, null, indent)}${eof}`;
}

describe('addDevDependencies', () => {
  it.each([
    ['2 spaces', 2],
    ['4 spaces', 4],
    ['a tab', '\t'],
  ])('keeps %s of indentation, the key order and the trailing newline', (_label, indent) => {
    const edit = addDevDependencies(pkg(indent), WANTED);

    expect(edit.added).toEqual(['@leclap/cli']);
    expect(edit.text).toBe(pkg(indent, { devDependencies: { '@leclap/cli': '1.2.3' } }));
  });

  it('keeps a file without a trailing newline as it was', () => {
    const edit = addDevDependencies(pkg(2, {}, ''), WANTED);

    expect(edit.text.endsWith('}')).toBe(true);
    expect(JSON.parse(edit.text).devDependencies).toEqual({ '@leclap/cli': '1.2.3' });
  });

  it('keeps CRLF line endings', () => {
    const edit = addDevDependencies(pkg(2).replaceAll('\n', '\r\n'), WANTED);

    expect(edit.text).toBe(pkg(2, { devDependencies: { '@leclap/cli': '1.2.3' } }).replaceAll('\n', '\r\n'));
  });

  it('leaves every other line as it was, a one-line scripts included', () => {
    const text = '{\n    "name": "app",\n    "scripts": { "build": "vite build" },\n    "private": true\n}\n';
    const edit = addDevDependencies(text, WANTED);

    expect(edit.text).toBe(
      '{\n    "name": "app",\n    "scripts": { "build": "vite build" },\n    "private": true,\n    "devDependencies": {\n        "@leclap/cli": "1.2.3"\n    }\n}\n'
    );
  });

  it('rewrites only the devDependencies block when it exists', () => {
    const text =
      '{\n  "scripts": { "a": "b" },\n  "devDependencies": {\n    "zod": "4.0.0"\n  },\n  "private": true\n}\n';

    expect(addDevDependencies(text, WANTED).text).toBe(
      '{\n  "scripts": { "a": "b" },\n  "devDependencies": {\n    "@leclap/cli": "1.2.3",\n    "zod": "4.0.0"\n  },\n  "private": true\n}\n'
    );
  });

  it('ignores a nested key and a string that look like devDependencies', () => {
    const text = '{\n  "pnpm": { "devDependencies": { "x": "1" } },\n  "note": "\\"devDependencies\\": {"\n}\n';
    const edit = addDevDependencies(text, WANTED);

    expect(JSON.parse(edit.text)).toEqual({
      pnpm: { devDependencies: { x: '1' } },
      note: '"devDependencies": {',
      devDependencies: { '@leclap/cli': '1.2.3' },
    });
  });

  it('adds the block to an empty object', () => {
    expect(addDevDependencies('{}\n', WANTED).text).toBe(
      '{\n  "devDependencies": {\n    "@leclap/cli": "1.2.3"\n  }\n}\n'
    );
  });

  it('uses two spaces for a file with no indentation to copy', () => {
    expect(addDevDependencies('{"name":"app"}\n', WANTED).text).toBe(
      '{\n  "name": "app",\n  "devDependencies": {\n    "@leclap/cli": "1.2.3"\n  }\n}\n'
    );
  });

  it('adds devDependencies when it is missing, after the keys that were there', () => {
    const keys = Object.keys(JSON.parse(addDevDependencies(pkg(2), WANTED).text));

    expect(keys).toEqual(['name', 'version', 'scripts', 'devDependencies']);
  });

  it('inserts into an existing devDependencies in alphabetical place, leaving the others alone', () => {
    const edit = addDevDependencies(pkg(2, { devDependencies: { eslint: '^9.0.0', zod: '4.0.0' } }), WANTED);

    expect(Object.entries(JSON.parse(edit.text).devDependencies)).toEqual([
      ['@leclap/cli', '1.2.3'],
      ['eslint', '^9.0.0'],
      ['zod', '4.0.0'],
    ]);
  });

  it('writes the exact version, with no caret', () => {
    expect(addDevDependencies(pkg(2), WANTED).text).toContain('"@leclap/cli": "1.2.3"');
  });

  it.each(['dependencies', 'devDependencies'])('keeps an entry already in %s, whatever its range', (field) => {
    const text = pkg(2, { [field]: { '@leclap/cli': '^0.9.0' } });
    const edit = addDevDependencies(text, WANTED);

    expect(edit.kept).toEqual(['@leclap/cli']);
    expect(edit.added).toEqual([]);
    expect(edit.text).toBe(text);
  });

  it('adds what is missing and keeps what is there, in one pass', () => {
    const text = pkg(2, { devDependencies: { 'playwright-core': '1.60.0' } });
    const edit = addDevDependencies(text, { ...WANTED, 'playwright-core': '1.65.1' });

    expect(edit.added).toEqual(['@leclap/cli']);
    expect(edit.kept).toEqual(['playwright-core']);
    expect(JSON.parse(edit.text).devDependencies['playwright-core']).toBe('1.60.0');
  });

  it('refuses a package.json that is not JSON, naming the problem', () => {
    expect(() => addDevDependencies('{ nope', WANTED)).toThrow(PackageJsonError);
  });

  it('refuses a package.json that is not an object', () => {
    expect(() => addDevDependencies('[]', WANTED)).toThrow(PackageJsonError);
  });
});
