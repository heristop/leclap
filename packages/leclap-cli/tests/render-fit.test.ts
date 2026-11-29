import { describe, expect, it } from 'vitest';
import type { ProjectConfig } from 'ffmpeg-video-composer';
import { checkCopy } from '../src/render-fit';

// A comparison label that fits a landscape pane but not a portrait one.
const template = {
  global: { orientation: 'landscape', musicEnabled: false },
  sections: [
    {
      type: 'color_background',
      name: 'cmp',
      options: { duration: 2 },
      layout: {
        type: 'comparison',
        duration: 2,
        panes: [{ source: 'a.webm', label: 'AVANT LA MODIF AVANT LA MODIF' }, { source: 'b.webm' }],
      },
    },
  ],
};

describe('checkCopy', () => {
  it('measures the labels in the format the render selects', async () => {
    const quiet = () => {};

    await expect(checkCopy(template, {} as ProjectConfig, quiet)).resolves.toEqual([]);
    await expect(checkCopy(template, { format: 'portrait' } as ProjectConfig, quiet)).rejects.toThrow(
      /sections\[0\]\.layout\.panes\[0\]\.label: the label is \d+px wide/
    );
  });
});
