import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile, container, loadConfig } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import FFmpegDeviceAdapter, { type NativeEngine } from '@/platform/ffmpeg/FFmpegDeviceAdapter';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import { testBuildDir } from './fixtures/build-dir';

// The whole chain a phone render uses to move the bar inside one section, with the real director and the real
// device adapter and only the native engine faked: director.setSegmentProgress -> adapter `-progress <file>` ->
// poll -> compilation-progress event. A single-section template must report progress BEFORE its run resolves.

const here = path.dirname(new URL(import.meta.url).pathname);
const buildDir = testBuildDir('device-progress-chain');
const library = path.resolve(here, '../../leclap-creative-kit/src/library');
const template = path.resolve(here, '../../leclap-creative-kit/src/templates/interview.json');

let real: AbstractFFmpeg;

beforeAll(async () => {
  await loadConfig(template);
  real = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
});

afterAll(() => container.registerInstance('ffmpegAdapter', real));

describe('in-section progress on the device path', () => {
  it('reaches the compilation-progress event while the section render is still running', async () => {
    fs.mkdirSync(buildDir, { recursive: true });
    const pending: string[] = [];
    const engine: NativeEngine = {
      probe: async () => ({
        code: 0,
        output: JSON.stringify({
          streams: [
            { codec_type: 'video', codec_name: 'h264', duration: '3' },
            { codec_type: 'audio', codec_name: 'aac', duration: '3', sample_rate: '44100' },
          ],
        }),
      }),
      run: async (args) => {
        const output = args.at(-1) as string;
        const progress = args[args.indexOf('-progress') + 1];

        fs.mkdirSync(path.dirname(output), { recursive: true });

        // The longest command is the section render: report its position while it runs.
        if (progress) {
          for (const micros of [500_000, 1_500_000, 2_500_000]) {
            fs.appendFileSync(progress, `frame=1\nout_time_us=${micros}\nprogress=continue\n`);
            pending.push(`tick ${micros}`);
            await new Promise((resolve) => setTimeout(resolve, 650));
          }
        }

        fs.writeFileSync(output, '');

        return { code: 0, log: '' };
      },
      progressFilePath: () => path.join(buildDir, `progress-${Date.now()}-${Math.random()}.txt`),
      readTextFile: async (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''),
    };

    container.registerInstance('ffmpegAdapter', new FFmpegDeviceAdapter(engine));

    const seen: Array<{ fraction: number; ticks: number }> = [];
    const descriptor = {
      global: { orientation: 'portrait', musicEnabled: false },
      sections: [{ type: 'project_video', name: 'video_1', options: { duration: 3 } }],
    } as unknown as TemplateDescriptor;
    const config = {
      buildDir,
      assetsDir: library,
      currentLocale: 'en',
      fields: {},
      userVideoPaths: { video_1: '/media/video_1.mp4' },
      audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
      skipValidation: true,
      codecConfig: { videoCodec: 'libopenh264' },
    } as unknown as ProjectConfig;

    await compile(config, descriptor, {
      onProgress: (fraction: number) => seen.push({ fraction, ticks: pending.length }),
    });

    // Some report arrived strictly between 0 and 1 before the section render had finished its last tick.
    expect(seen.some((s) => s.fraction > 0 && s.fraction < 1 && s.ticks < 3)).toBe(true);
  }, 30000);
});
