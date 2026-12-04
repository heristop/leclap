import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile, container, loadConfig } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type { RenderManifest } from '@/core/determinism/manifest';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import { DryRunFFmpeg } from './fixtures/dry-run-ffmpeg';
import { testBuildDir } from './fixtures/build-dir';

// Privacy invariant: whenever options.redact is non-empty, the redact chain is in the command or the compile
// fails with redact_unavailable. It is never silently dropped, whatever else the section does with its source.

const buildDir = testBuildDir('redact-guard');
const footage = path.join(buildDir, 'fixtures', 'capture.mp4');
const here = path.dirname(fileURLToPath(import.meta.url));
const library = path.resolve(here, '../../leclap-creative-kit/src/library');
const still = 'backgrounds/cafe-table.jpg';
const REDACT = [{ x: 401, y: 201, w: 399, h: 240 }];
let realAdapter: AbstractFFmpeg;

const image = { name: 'card', type: 'image', url: still, options: { position: '10:10', scale: '120:60' } };

const SHAPES: Record<string, { section: Record<string, unknown>; options?: Record<string, unknown> }> = {
  plain: { section: {} },
  'fit off': { section: {}, options: { fit: 'off' } },
  letterbox: { section: {}, options: { fit: 'letterbox' } },
  blur: { section: {}, options: { fit: 'blur' } },
  'image input': { section: { inputs: [image] } },
  'image input, fit off': { section: { inputs: [image] }, options: { fit: 'off' } },
  chromaKey: { section: { chromaKey: { color: '#00ff00' } } },
  'unmuted clip': { section: {}, options: { muteSection: false } },
  'clip range': { section: {}, options: { clip: { from: 0.2, to: 1.2 } } },
  'kept windows': { section: {}, options: { keep: [[0, 0.6]] } },
  cutaway: { section: { cutaways: [{ url: still, at: 0.2, duration: 0.3 }] } },
  project_video: { section: { type: 'project_video' } },
  'project_video with input': { section: { type: 'project_video', inputs: [image] }, options: { fit: 'off' } },
};

beforeAll(async () => {
  fs.mkdirSync(path.dirname(footage), { recursive: true });
  fs.writeFileSync(footage, '');
  await loadConfig(path.resolve(buildDir, 'none.json')).catch(() => undefined);
  realAdapter = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
  const probe = { duration: 2, videoCodec: 'h264', audioCodec: 'aac', sampleRate: 44100, width: 1280, height: 720 };
  container.registerInstance('ffmpegAdapter', new DryRunFFmpeg(probe));
});

afterAll(() => {
  container.registerInstance('ffmpegAdapter', realAdapter);
});

async function build(shape: { section: Record<string, unknown>; options?: Record<string, unknown> }) {
  const config = {
    buildDir,
    assetsDir: library,
    currentLocale: 'en',
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig: { orientation: 'landscape', scale: '640:360' },
    userVideoPaths: { shot: footage },
    skipValidation: true,
  } as unknown as ProjectConfig;
  const projectVideo = shape.section.type === 'project_video';
  const descriptor = {
    global: { orientation: 'landscape', musicEnabled: false, fps: 25 },
    sections: [
      {
        name: 'shot',
        type: 'video',
        ...shape.section,
        options: { duration: 1, ...(projectVideo ? {} : { videoUrl: footage }), redact: REDACT, ...shape.options },
      },
    ],
  } as unknown as TemplateDescriptor;
  let manifest: RenderManifest | undefined;
  let failure: Error | undefined;
  const output = await compile(config, descriptor, {
    onManifest: (m) => (manifest = m),
    onError: (e) => (failure = e),
  });

  return { output, failure, commands: manifest?.graph.commands.join('\n') ?? '' };
}

describe('options.redact is never silently dropped', () => {
  for (const [name, shape] of Object.entries(SHAPES)) {
    it(
      name,
      async () => {
        const { output, failure, commands } = await build(shape);

        if (!output) {
          expect(failure?.message ?? '').toMatch(/redact_unavailable/);

          return;
        }

        expect(commands).toContain('flags=neighbor');
      },
      60000
    );
  }
});
