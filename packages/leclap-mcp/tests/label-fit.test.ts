import 'reflect-metadata';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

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
