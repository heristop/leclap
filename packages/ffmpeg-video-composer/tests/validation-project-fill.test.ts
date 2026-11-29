import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { TemplateValidator } from '@/services/TemplateValidator';
import { ColorToken } from '@/schemas/color-token.schemas';

// A direct `{{ project.* }}` in a typed slot: the build fills it from ProjectConfig.project before the
// descriptor renders, so validation fills it too and judges the value the build draws.
const project = { accent: '#ff0066', length: 2 };

function template(backgroundColor: unknown, duration: unknown = 1): Record<string, unknown> {
  return {
    global: { orientation: 'landscape', musicEnabled: false },
    sections: [{ type: 'color_background', name: 'card', options: { duration, backgroundColor } }],
  };
}

describe('validation of direct project placeholders', () => {
  it('accepts a project colour and number in typed slots, as the build fills them', () => {
    const result = new TemplateValidator().validateTemplate(template('{{ project.accent }}', '{{ project.length }}'), {
      project,
    });

    expect(result.errors).toBeUndefined();
    expect(result.success).toBe(true);
  });

  it('judges the filled value, so a project value that is no colour is still refused', () => {
    const result = new TemplateValidator().validateTemplate(template('{{ project.accent }}'), {
      project: { accent: 'not a colour!' },
    });

    expect(result.success).toBe(false);
  });

  it('accepts a dotted placeholder as a colour token when no project is given', () => {
    expect(ColorToken.safeParse('{{ project.accent }}').success).toBe(true);
    expect(ColorToken.safeParse('{{ project.brand.accent }}@0.5').success).toBe(true);
    expect(ColorToken.safeParse('{{ project. }}').success).toBe(false);
  });
});
