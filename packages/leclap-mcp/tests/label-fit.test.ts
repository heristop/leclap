import 'reflect-metadata';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { prepareCompose } from '../src/tools/composeVideo.js';
import { registerValidateTemplate } from '../src/tools/validateTemplate.js';

type Handler = (
  args: Record<string, unknown>
) => Promise<{ isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> }>;

function validateHandler(): Handler {
  let captured: Handler | undefined;
  const server = { registerTool: (_name: string, _meta: unknown, cb: Handler) => (captured = cb) };

  registerValidateTemplate(server as never, {
    mediaDir: path.join(process.cwd(), 'media'),
    outputDir: path.join(process.cwd(), 'out'),
    renderTimeoutMs: 1000,
  });

  return captured as Handler;
}

function template(label: string): Record<string, unknown> {
  return {
    global: { orientation: 'landscape', musicEnabled: false },
    sections: [
      {
        type: 'color_background',
        name: 'cmp',
        options: { backgroundColor: '#000000', duration: 2 },
        layout: {
          type: 'comparison',
          duration: 2,
          panes: [{ source: 'a.webm', label }, { source: 'b.webm' }],
        },
      },
    ],
  };
}

describe('validate_template copy fit', () => {
  it('fails on a label wider than its pill, naming the authored path and both widths', async () => {
    const result = await validateHandler()({ template: template('AVANT LA MODIFICATION '.repeat(4).trim()) });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/sections\[0\]\.layout\.panes\[0\]\.label: the label is \d+px wide/);
    expect(result.structuredContent).toMatchObject({
      valid: false,
      errors: [{ code: 'label_overflow', path: 'sections[0].layout.panes[0].label' }],
    });
  });

  it('accepts copy that fits', async () => {
    const result = await validateHandler()({ template: template('BEFORE') });

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({ valid: true });
  });
});

// An HTML layer whose copy wraps past its box: both tools refuse it, naming the field, before anything renders.
function summaryCard(height: number): Record<string, unknown> {
  return {
    global: { orientation: 'landscape', musicEnabled: false, fields: { summary: { type: 'text' } } },
    sections: [
      {
        type: 'color_background',
        name: 'evidence_intro',
        options: { backgroundColor: '#141416', duration: 2 },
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
  };
}

describe('copy fit of html layers', () => {
  const fields = { summary: 'Viewport cursor switches both ways, the I-beam over page text, your own cursor image' };
  const config = {
    mediaDir: path.join(process.cwd(), 'media'),
    outputDir: path.join(process.cwd(), 'out'),
    renderTimeoutMs: 1000,
  };

  it('validate_template fails on copy a box edge would cut, naming the field and the lines', async () => {
    const result = await validateHandler()({ template: summaryCard(40), fields });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Copy does not fit:');
    expect(result.content[0].text).toContain(
      'summary: the copy wraps onto 2 lines in the summary layer of evidence_intro, its 864×40 px box holds 1'
    );
    expect(result.structuredContent).toMatchObject({
      valid: false,
      errors: [{ code: 'html_text_overflow', path: 'summary' }],
    });
  });

  it('compose_video refuses it before anything renders', async () => {
    const result = await prepareCompose({ template: summaryCard(40), fields } as never, config);

    expect(result).toMatchObject({ isError: true, structuredContent: { errors: [{ code: 'html_text_overflow' }] } });
  });

  it('validate_template accepts the copy in a box that holds it', async () => {
    const result = await validateHandler()({ template: summaryCard(64), fields });

    expect(result.isError).toBeUndefined();
  });
});
