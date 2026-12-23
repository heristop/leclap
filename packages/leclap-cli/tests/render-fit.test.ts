import { describe, expect, it } from 'vitest';
import type { ProjectConfig } from 'ffmpeg-video-composer';
import { checkCopy, validationAdvisories } from '../src/render-fit';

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
    await expect(checkCopy(template, {} as ProjectConfig)).resolves.toEqual([]);
    await expect(checkCopy(template, { format: 'portrait' } as ProjectConfig)).rejects.toThrow(
      /sections\[0\]\.layout\.panes\[0\]\.label: the label is \d+px wide/
    );
  });
});

// An HTML layer whose copy wraps past its box: the render refuses it before any section is encoded.
const summaryCard = (height: number) => ({
  global: { orientation: 'landscape', musicEnabled: false, fields: { summary: { type: 'text' } } },
  sections: [
    {
      type: 'color_background',
      name: 'evidence_intro',
      options: { duration: 2, backgroundColor: '#141416' },
      inputs: [
        {
          type: 'html',
          name: 'summary',
          width: 864,
          height,
          html: '<div class="line"><p class="summary">{{ summary }}</p></div>',
          css: `.line { display: flex; align-items: center; width: 864px; height: ${height}px } .summary { margin: 0; font: 400 24px Rubik; line-height: 32px }`,
        },
      ],
    },
  ],
});

describe('checkCopy of html layers', () => {
  const fields = { summary: 'Viewport cursor switches both ways, the I-beam over page text, your own cursor image' };

  it('refuses copy a box edge would cut, naming the field and the lines', async () => {
    await expect(checkCopy(summaryCard(40), { fields } as ProjectConfig)).rejects.toThrow(
      'summary: the copy wraps onto 2 lines in the summary layer of evidence_intro, its 864×40 px box holds 1'
    );
  });

  it('renders the same copy in a box that holds it', async () => {
    await expect(checkCopy(summaryCard(64), { fields } as ProjectConfig)).resolves.toEqual([]);
  });
});

describe('validationAdvisories', () => {
  it('leaves out what is only true of the other hosts: a render runs on Node, where trimSilence is applied', async () => {
    const take = {
      global: { musicEnabled: false },
      sections: [{ type: 'project_video', name: 'take', options: { trimSilence: true } }],
    };
    const codes = (await validationAdvisories(take, {} as ProjectConfig)).map((found) => found.code);

    expect(codes).not.toContain('trim_silence_host_only');
  });
});
