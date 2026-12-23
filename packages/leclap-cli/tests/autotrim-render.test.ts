import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { autotrimVideo } from '../src/autotrim';

// The real thing, end to end, on a text-to-speech take with two spoken "euh": the macOS voice, whisper-cli and
// a whisper model are all needed, so it runs where they are and is skipped elsewhere (no media is committed).

const execFileAsync = promisify(execFile);
const MODEL = process.env.LECLAP_WHISPER_MODEL ?? '';

function has(command: string, args: string[]): boolean {
  try {
    execFileSync(command, args, { stdio: 'ignore' });

    return true;
  } catch {
    return false;
  }
}

function voices(): string {
  try {
    return execFileSync('say', ['-v', '?']).toString();
  } catch {
    return '';
  }
}

const ready =
  process.platform === 'darwin' &&
  has('which', ['whisper-cli']) &&
  voices().includes('Thomas') &&
  MODEL !== '' &&
  fs.existsSync(MODEL);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-autotrim-test-'));
const take = path.join(work, 'take.mp4');

async function seconds(file: string): Promise<number> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'csv=p=0',
    file,
  ]);

  return Number(stdout.trim());
}

describe.runIf(ready)('autotrimVideo on a spoken take', () => {
  beforeAll(async () => {
    const speech = path.join(work, 'speech.aiff');

    await execFileAsync('say', [
      '-v',
      'Thomas',
      '-o',
      speech,
      "Bonjour à tous. Aujourd'hui, euh, je voulais vous présenter le projet. Il avance bien, euh, et nous livrons demain matin.",
    ]);
    await execFileAsync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-i',
      speech,
      '-f',
      'lavfi',
      '-i',
      'color=c=0x24304f:s=640x360:r=30',
      '-t',
      '8',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      take,
    ]);
  }, 120_000);

  it('writes <name>.trimmed.mp4 shorter by the pinned cuts, within one frame', async () => {
    const result = await autotrimVideo({ input: take, language: 'fr' });
    const removed = result.cuts.reduce((sum, [from, to]) => sum + (to - from), 0);

    expect(result.output).toBe(path.join(work, 'take.trimmed.mp4'));
    expect(result.cuts.length).toBeGreaterThanOrEqual(1);
    // Each cut is 10 ms wider for the crossfade than the pinned bounds.
    const expected = (await seconds(take)) - removed - result.cuts.length * 0.01;

    expect(Math.abs((await seconds(result.output)) - expected)).toBeLessThan(1 / 30 + 0.02);
  }, 300_000);
});
