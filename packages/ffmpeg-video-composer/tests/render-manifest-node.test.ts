import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProjectConfig } from '@/core/types';
import { sha256Hex } from '@/core/determinism/sha256';
import { createNodeRenderManifest, digestRenderedFile } from '@/services/render-manifest-node';

// The manifest records what changes the pixels, so `leclap verify --rerender` can replay the render: the
// `{{ project.* }}` values (leclap.config.json) fill the template like the fields do.
function manifestOf(config: Partial<ProjectConfig>) {
  return createNodeRenderManifest({
    descriptor: { sections: [] },
    config: { buildDir: '/tmp/build', ...config } as ProjectConfig,
    commands: [],
    deterministic: true,
    output: '/tmp/build/missing.mp4',
    ffmpegVersion: null,
  });
}

describe('createNodeRenderManifest config', () => {
  it('records the project values of the render', () => {
    expect(manifestOf({ project: { name: 'Shop', accent: '#ff0066' } }).config.project).toEqual({
      name: 'Shop',
      accent: '#ff0066',
    });
  });

  it('adds no project key to a render without one', () => {
    expect(Object.hasOwn(manifestOf({}).config, 'project')).toBe(false);
  });
});

describe('digestRenderedFile', () => {
  let dir = '';

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-digest-'));
  });

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  function fileOf(name: string, bytes: number): { file: string; data: Uint8Array } {
    const data = new Uint8Array(bytes);

    for (let at = 0; at < bytes; at++) data[at] = (at * 31 + (at >>> 11)) & 0xff;

    const file = path.join(dir, name);
    fs.writeFileSync(file, data);

    return { file, data };
  }

  it('gives the sha256 and size of a file spanning several read chunks', () => {
    const { file, data } = fileOf('chunks.bin', 3 * 1024 * 1024 + 17);

    expect(digestRenderedFile(file)).toEqual({ sha256: sha256Hex(data), bytes: data.length });
  });

  it('digests an empty file', () => {
    const { file } = fileOf('empty.bin', 0);

    expect(digestRenderedFile(file)).toEqual({ sha256: sha256Hex(new Uint8Array(0)), bytes: 0 });
  });

  // Manifests digest every source clip and the output: the platform-neutral TypeScript SHA-256 runs at ~50 MB/s and
  // buffered the whole file twice; Node's native hash streams it at GB/s.
  it('digests a 32 MB render in well under a second', () => {
    const { file } = fileOf('render.bin', 32 * 1024 * 1024);
    const started = performance.now();

    digestRenderedFile(file);

    expect(performance.now() - started).toBeLessThan(300);
  });
});
