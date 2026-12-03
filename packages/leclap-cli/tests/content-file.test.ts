import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadContentFile } from '../src/content-file';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'content-file-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function write(name: string, body: string): Promise<string> {
  const file = path.join(tmp, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);

  return file;
}

describe('loadContentFile', () => {
  it('drops underscore keys at every depth', async () => {
    await write(
      'content.json',
      JSON.stringify({ _note: 'x', intro: { _note: 'y', headline: 'Hi' }, list: [{ _n: 1, a: 2 }] })
    );

    expect(await loadContentFile('content.json', tmp)).toEqual({ intro: { headline: 'Hi' }, list: [{ a: 2 }] });
  });

  it('resolves the one capture of a walkthrough viewport and keeps its mode and steps', async () => {
    await write('raw/tour.webm', 'x');
    await write(
      'content.json',
      JSON.stringify({
        viewports: [
          {
            name: 'tour',
            mode: 'walkthrough',
            steps: [{ at: 1, text: 'Open' }],
            sides: [{ capture: 'raw/tour.webm' }],
          },
        ],
      })
    );

    expect(await loadContentFile('content.json', tmp)).toEqual({
      viewports: [
        {
          name: 'tour',
          mode: 'walkthrough',
          steps: [{ at: 1, text: 'Open' }],
          sides: [{ capture: path.join(tmp, 'raw/tour.webm') }],
        },
      ],
    });
  });

  it('resolves an existing relative file against the content file directory', async () => {
    await write('raw/before.webm', 'x');
    await write('content.json', JSON.stringify({ before: 'raw/before.webm' }));

    expect(await loadContentFile('content.json', tmp)).toEqual({ before: path.join(tmp, 'raw/before.webm') });
  });

  it('leaves a relative string that is not a file untouched', async () => {
    await write('content.json', JSON.stringify({ label: 'Filter alerts' }));

    expect(await loadContentFile('content.json', tmp)).toEqual({ label: 'Filter alerts' });
  });

  it('names the file and the reason on invalid JSON', async () => {
    await write('content.json', '{ nope');

    await expect(loadContentFile('content.json', tmp)).rejects.toThrow(/content\.json is not valid JSON/);
  });

  it('names a missing file', async () => {
    await expect(loadContentFile('absent.json', tmp)).rejects.toThrow(/--content: absent\.json not found/);
  });

  it('refuses a non-object document', async () => {
    await write('content.json', '[1]');

    await expect(loadContentFile('content.json', tmp)).rejects.toThrow('--content: expected a JSON object');
  });
});

describe('loadContentFile with a schema reference', () => {
  it('drops $schema: it is for the editor, never a value', async () => {
    await write('content.json', JSON.stringify({ $schema: './evidence.content.schema.json', ticket: 'T-1' }));

    expect(await loadContentFile('content.json', tmp)).toEqual({ ticket: 'T-1' });
  });
});
