import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fileDigest } from '@/services/command-inputs-node';

describe('fileDigest cache', () => {
  let dir = '';

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-file-digest-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function write(name: string, text: string, mtime = new Date('2024-01-01T00:00:00Z')): string {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    fs.utimesSync(file, mtime, mtime);

    return file;
  }

  it('keeps the digests of a few hundred inputs, a realistic template working set', async () => {
    const files = Array.from({ length: 600 }, (_, at) => write(`clip-${at}.bin`, `clip ${at}`));

    await Promise.all(files.map((file) => fileDigest(file)));
    const read = vi.spyOn(fs, 'createReadStream');
    await Promise.all(files.map((file) => fileDigest(file)));

    expect(read).not.toHaveBeenCalled();
  });

  it('digests again a file replaced by one of the same size and mtime', async () => {
    const file = write('swap.bin', 'aaaa');
    const first = await fileDigest(file);

    const other = write('swap-next.bin', 'bbbb');
    fs.renameSync(other, file);

    expect(await fileDigest(file)).not.toBe(first);
  });
});
