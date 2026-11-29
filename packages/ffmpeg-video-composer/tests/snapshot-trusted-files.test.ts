import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import type { ProjectConfig } from '@/core/types';
import { renderVideo } from '@/services/snapshot-node';

describe('snapshot render config', () => {
  it('passes the files the host bound by exact path on to the engine', async () => {
    const seen: ProjectConfig[] = [];
    const engine = {
      compile: async (config: ProjectConfig) => {
        seen.push(config);

        return '/build/output.mp4';
      },
    };

    await renderVideo(engine, { sections: [] }, '/build', { outDir: '/out', trustedFiles: ['/work/before.webm'] });

    expect(seen[0]?.trustedFiles).toEqual(['/work/before.webm']);
  });

  it('reads global.fonts from the font dirs the host names, as a render does', async () => {
    const seen: ProjectConfig[] = [];
    const engine = {
      compile: async (config: ProjectConfig) => {
        seen.push(config);

        return '/build/output.mp4';
      },
    };

    await renderVideo(engine, { sections: [] }, '/build', { outDir: '/out', fontDirs: ['/work/fonts'] });

    expect(seen[0]?.fontDirs).toEqual(['/work/fonts']);
  });
});
