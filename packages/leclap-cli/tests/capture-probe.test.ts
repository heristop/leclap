import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { engineCaptureProbe } from '../src/capture-probe';

function available(binary: string): boolean {
  try {
    execFileSync(binary, ['-version'], { stdio: 'ignore' });

    return true;
  } catch {
    return false;
  }
}

const probeable = available('ffmpeg') && available('ffprobe');

describe.skipIf(!probeable)('engineCaptureProbe', () => {
  let tmp: string;
  let capture: string;

  beforeAll(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'capture-probe-'));
    capture = path.join(tmp, 'capture.png');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=64x48', '-frames:v', '1', capture], {
      stdio: 'ignore',
    });
  });

  afterAll(() => fs.rm(tmp, { recursive: true, force: true }));

  it('reads the size of a capture', async () => {
    expect(await engineCaptureProbe(capture)).toEqual({ width: 64, height: 48 });
  });

  it('answers null for a relative path, a missing file and a file that is not media', async () => {
    const notes = path.join(tmp, 'notes.txt');
    await fs.writeFile(notes, 'plain text');

    expect(await engineCaptureProbe('capture.png')).toBeNull();
    expect(await engineCaptureProbe(path.join(tmp, 'missing.png'))).toBeNull();
    expect(await engineCaptureProbe(notes)).toBeNull();
  });
});
