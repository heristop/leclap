import { describe, expect, it } from 'vitest';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';
import { TemplateValidator } from '@/services/TemplateValidator';

// What the expansion learns (a comparison pane past the frame, an anchor with no comparison) is only known once
// the partials and the repeats have expanded with the render's values: the validation that expands them carries
// it, so `leclap validate` and the render log show it for a content-driven template.

const anchored = {
  global: { orientation: 'landscape' },
  sections: [
    {
      name: 'card',
      type: 'color_background',
      options: { backgroundColor: '#000000', duration: 2 },
      inputs: [
        {
          name: 'x',
          type: 'html',
          html: '<p>x</p>',
          width: 10,
          height: 10,
          options: { anchor: { pane: 0, edge: 'above' } },
        },
      ],
    },
  ],
};

describe('validateTemplate carries the expansion warnings', () => {
  it('reports an anchor on a section with no comparison as a warning', () => {
    const result = new BaseTemplateValidator().validateTemplate(anchored);

    expect(result.success).toBe(true);
    expect(result.warnings ?? []).toMatchObject([
      { code: 'comparison_anchor_unused', path: 'sections[0].inputs[0].options.anchor' },
    ]);
  });
});

describe('getMotionWarnings keeps the comparison findings (MCP and web read them there)', () => {
  it('reports an anchor on a section with no comparison', () => {
    expect(new TemplateValidator().getMotionWarnings(anchored)).toMatchObject([
      { code: 'comparison_anchor_unused', path: 'sections[0].inputs[0].options.anchor' },
    ]);
  });
});
