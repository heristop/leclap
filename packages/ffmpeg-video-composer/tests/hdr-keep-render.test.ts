import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type { RenderManifest } from '@/core/determinism/manifest';
import { testBuildDir } from './fixtures/build-dir';

// HDR footage cut by keep windows: the windows read the clip once per leg and only the joined legs reach
// zscale, which needs the clip's own colour matrix. The BT.709 colour pass must leave every leg of that
// clip as it comes. It runs on ffmpeg-static, the engine's Node fallback, which has zscale (the FFmpeg on
// PATH may not), and is skipped, saying so, where that binary or its zscale is missing.

function staticFfmpeg(): string | null {
  try {
    const binary = createRequire(import.meta.url)('ffmpeg-static') as string | null;

    return binary && fs.existsSync(binary) ? binary : null;
  } catch {
    return null;
  }
}

const binary = staticFfmpeg();
const hasZscale = binary !== null && /\szscale\s/.test(execFileSync(binary, ['-hide_banner', '-filters']).toString());
const buildDir = testBuildDir('hdr-keep-render');

if (!hasZscale) console.warn('hdr-keep-render: skipped, ffmpeg-static with zscale is not installed');

afterAll(() => fs.rmSync(buildDir, { recursive: true, force: true }));

describe.skipIf(!hasZscale)('HDR footage with keep windows (ffmpeg-static, zscale)', () => {
  it('tone-maps the joined keep legs and renders', async () => {
    const clip = path.join(buildDir, 'hdr.mp4');

    fs.mkdirSync(buildDir, { recursive: true });
    const source = ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=5'];
    const frames = ['-vf', 'setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc'];
    const tags = ['-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc'];

    execFileSync(binary as string, [...source, ...frames, '-c:v', 'libx264', '-pix_fmt', 'yuv420p10le', ...tags, clip]);

    const descriptor = {
      meta: { name: 'hdr-keep' },
      global: { musicEnabled: false },
      sections: [
        {
          type: 'project_video',
          name: 'hdr',
          options: {
            keep: [
              [0.5, 1.5],
              [3, 4],
            ],
            muteSection: true,
          },
        },
      ],
    } as unknown as TemplateDescriptor;
    const config = {
      buildDir,
      assetsDir: buildDir,
      currentLocale: 'en',
      audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
      videoConfig: { orientation: 'landscape', scale: '320:180' },
      userVideoPaths: { hdr: clip },
      ffmpegPath: binary,
    } as unknown as ProjectConfig;
    const captured: { manifest?: RenderManifest; error?: Error } = {};
    const output = await compile(config, descriptor, {
      onManifest: (manifest) => (captured.manifest = manifest),
      onError: (error) => (captured.error = error),
    });

    expect(captured.error?.message).toBeUndefined();
    expect(output).not.toBeNull();
    expect(captured.manifest?.graph.commands.some((command) => command.includes('tonemap=hable'))).toBe(true);
  }, 240_000);
});
