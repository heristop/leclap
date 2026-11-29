import { describe, expect, it } from 'vitest';
import { createNodeRenderManifest } from '../src/services/render-manifest-node';

// A manifest has to carry what is needed to render it again: for a multi-format render that includes the
// format the descriptor's `$format` values were resolved for.

function manifestFor(format?: 'landscape' | 'portrait' | 'square') {
  return createNodeRenderManifest({
    descriptor: { global: {}, sections: [] },
    config: { format },
    commands: [],
    deterministic: true,
    output: '/nonexistent/output.mp4',
    ffmpegVersion: null,
  });
}

describe('render manifest config', () => {
  it.each(['landscape', 'portrait', 'square'] as const)('records the %s format it was rendered for', (format) => {
    expect(manifestFor(format).config.format).toBe(format);
  });

  it('records no format for a render that did not pick one', () => {
    expect(manifestFor().config.format).toBeNull();
  });
});
