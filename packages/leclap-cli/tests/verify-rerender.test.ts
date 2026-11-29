import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RenderManifest } from 'ffmpeg-video-composer';
import { boundRerenderConfig, rerenderConfig } from '../src/commands/verify';

// A manifest is a file from anywhere: its descriptor is validated again before it is re-rendered, as it
// was for the recorded render (the build clones the descriptor, so the recorded one is the authored one).

const manifest = {
  schemaVersion: 1,
  engine: { name: 'ffmpeg-video-composer', version: '3.1.0' },
  ffmpeg: { version: '8.1.1' },
  deterministic: true,
  template: { sha256: 'aaaa', seed: 0, descriptor: {} },
  config: {},
  assets: [],
  graph: { sha256: 'gggg', commands: [] },
  output: { sha256: 'oooo', bytes: 10 },
} as unknown as RenderManifest;

describe('verify --rerender config', () => {
  it('validates the recorded descriptor instead of skipping the schema', () => {
    const config = rerenderConfig({ manifest, buildDir: '/tmp/b', assetsDir: '/tmp/a', inputs: {} });

    expect(config.skipValidation).not.toBe(true);
  });
});

describe('verify --rerender --allow-raw-filters', () => {
  it('keeps the authored-filter allow-list by default', () => {
    expect(
      rerenderConfig({ manifest, buildDir: '/tmp/b', assetsDir: '/tmp/a', inputs: {} }).allowRawFilters
    ).toBeFalsy();
  });

  it('trusts the recorded template raw filters only when asked', () => {
    const config = rerenderConfig({
      manifest,
      buildDir: '/tmp/b',
      assetsDir: '/tmp/a',
      inputs: {},
      allowRawFilters: true,
    });

    expect(config.allowRawFilters).toBe(true);
  });
});

describe('verify --rerender format', () => {
  const withFormat = (format?: string) => ({ ...manifest, config: { format } }) as unknown as RenderManifest;

  it.each(['portrait', 'square', 'landscape'])('renders the recorded %s format again', (format) => {
    const config = rerenderConfig({
      manifest: withFormat(format),
      buildDir: '/tmp/b',
      assetsDir: '/tmp/a',
      inputs: {},
    });

    expect(config.format).toBe(format);
  });

  it('renders a manifest without a recorded format the default way', () => {
    expect(
      rerenderConfig({ manifest: withFormat(), buildDir: '/tmp/b', assetsDir: '/tmp/a', inputs: {} }).format
    ).toBeUndefined();
  });

  it('refuses a recorded format the engine does not know', () => {
    expect(() =>
      rerenderConfig({ manifest: withFormat('imax-70mm'), buildDir: '/tmp/b', assetsDir: '/tmp/a', inputs: {} })
    ).toThrow(/format/);
  });
});

describe('verify --rerender of an evidence render', () => {
  it('replays the project values and binds the captures the recorded content names', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-verify-')));
    const capture = path.join(root, 'before.webm');
    await fs.writeFile(capture, Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]));
    const recorded = {
      ...manifest,
      template: {
        ...manifest.template,
        descriptor: { global: { fields: { capture: { type: 'media' } } }, sections: [] },
      },
      config: { fields: { capture }, project: { name: 'Shop' } },
    } as unknown as RenderManifest;

    const config = await boundRerenderConfig(
      { manifest: recorded, buildDir: '/tmp/b', assetsDir: '/tmp/a', inputs: {} },
      root
    );
    await fs.rm(root, { recursive: true, force: true });

    expect(config.project).toEqual({ name: 'Shop' });
    expect(config.trustedFiles).toEqual([capture]);
    expect(config.userVideoPaths).toEqual({ [capture]: capture });
  });
});
