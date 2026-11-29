import { describe, expect, it } from 'vitest';
import type { ProjectConfig } from '@/core/types';
import { createNodeRenderManifest } from '@/services/render-manifest-node';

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
