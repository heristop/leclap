import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile, container, loadConfig } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import { DryRunFFmpeg } from './fixtures/dry-run-ffmpeg';
import { testBuildDir } from './fixtures/build-dir';

// A redaction that cannot be applied stops the render: a probe that reports no capture size is an error, never a
// skipped effect (the dry-run adapter's probe carries a length but no size).

const buildDir = testBuildDir('redact-unavailable');
const footage = path.join(buildDir, 'fixtures', 'capture.mp4');
let realAdapter: AbstractFFmpeg;

beforeAll(async () => {
  fs.mkdirSync(path.dirname(footage), { recursive: true });
  fs.writeFileSync(footage, '');
  await loadConfig(path.resolve(buildDir, 'none.json')).catch(() => undefined);
  realAdapter = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
  container.registerInstance('ffmpegAdapter', new DryRunFFmpeg());
});

afterAll(() => {
  container.registerInstance('ffmpegAdapter', realAdapter);
});

describe('options.redact without a probed capture size', () => {
  it('fails with redact_unavailable', async () => {
    const config = {
      buildDir,
      assetsDir: buildDir,
      currentLocale: 'en',
      audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
      videoConfig: { orientation: 'landscape', scale: '320:180' },
    } as unknown as ProjectConfig;
    const descriptor = {
      global: { orientation: 'landscape', musicEnabled: false },
      sections: [
        {
          name: 'shot',
          type: 'video',
          options: { duration: 1, videoUrl: footage, redact: [{ x: 0, y: 0, w: 10, h: 10 }] },
        },
      ],
    } as unknown as TemplateDescriptor;
    let failure: Error | undefined;

    const output = await compile(config, descriptor, { onError: (e) => (failure = e) });

    expect(output).toBeNull();
    expect(failure?.message).toMatch(/redact_unavailable/);
  }, 60000);
});
