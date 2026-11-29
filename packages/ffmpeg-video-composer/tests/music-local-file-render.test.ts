import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

const execFileAsync = promisify(execFile);

// A local sound file named as the music url plays through the real mix, in AAC (an evidence logo beat's
// jingle): loud on the section that turns the music up, silent where the music volume is 0. The ducking mix
// (normalize=0) keeps it at its recorded level.

const buildDir = testBuildDir('music-local-file-render');

async function meanVolume(file: string, from: number, seconds: number): Promise<number> {
  const args = ['-v', 'info', '-ss', String(from), '-t', String(seconds), '-i', file];
  const { stderr } = await execFileAsync('ffmpeg', [...args, '-af', 'volumedetect', '-f', 'null', '-']);

  return Number(/mean_volume: (-?[\d.]+|-inf) dB/.exec(stderr)?.[1] ?? '-inf');
}

describe('a local sound file as the music', () => {
  it('plays an m4a beside the project on the section that turns it up', async () => {
    const jingle = path.join(buildDir, 'brand/jingle.m4a');

    fs.mkdirSync(path.dirname(jingle), { recursive: true });
    const tone = 'sine=frequency=440:duration=1.5:sample_rate=48000';

    await execFileAsync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      tone,
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      jingle,
    ]);

    const descriptor = {
      global: {
        orientation: 'landscape',
        fps: 30,
        musicEnabled: true,
        music: { name: 'logo-beat', url: jingle },
        audio: { musicVolume: 0, ducking: true },
        transition: { type: 'cut' },
      },
      sections: [
        {
          name: 'beat',
          type: 'color_background',
          options: { backgroundColor: '#ffffff', duration: 1.5, musicVolume: 1 },
        },
        { name: 'rest', type: 'color_background', options: { backgroundColor: '#ffffff', duration: 1.5 } },
      ],
    } as unknown as TemplateDescriptor;
    const config = { buildDir, currentLocale: 'en', fields: {}, userVideoPaths: {} } as unknown as ProjectConfig;
    const output = (await compile(config, descriptor)) as string;

    expect(output).not.toBeNull();
    expect(await meanVolume(output, 0.3, 0.9)).toBeGreaterThan(-30);
    expect(await meanVolume(output, 1.9, 0.9)).toBeLessThan(-60);
  }, 240000);
});
