import { describe, expect, it } from 'vitest';
import { applyComposeFormat, formatArg, prepareComposeTemplate, resolutionArg } from '../src/compose/format.js';

const template = {
  global: { orientation: 'landscape' },
  sections: [
    {
      name: 'hook',
      type: 'color_background',
      options: { backgroundColor: '#000000', duration: { $format: { default: 3, portrait: 2 } } },
    },
    { name: 'extra', type: 'color_background', options: { backgroundColor: '#000000', duration: 1 } },
  ],
  formats: { portrait: { global: { platform: 'shorts' }, sections: { extra: { remove: true } } } },
};

describe('compose_video format', () => {
  it('resolves the template to the requested format before it is checked or rendered', () => {
    const result = applyComposeFormat({ template, format: 'portrait' as const });

    expect(result).not.toHaveProperty('isError');

    const resolved = (result as { template: Record<string, any> }).template;

    expect(resolved.global).toEqual({ orientation: 'portrait', platform: 'shorts' });
    expect(resolved.sections.map((section: { name: string }) => section.name)).toEqual(['hook']);
    expect(resolved.sections[0].options.duration).toBe(2);
    expect(resolved).not.toHaveProperty('formats');
  });

  it('resolves the base format when none is requested, and leaves plain templates alone', () => {
    const base = applyComposeFormat({ template }) as { template: Record<string, any> };
    const plain = { template: { sections: [] } };

    expect(base.template.sections).toHaveLength(2);
    expect(base.template.sections[0].options.duration).toBe(3);
    expect(applyComposeFormat(plain)).toBe(plain);
  });

  it('fails with the format problem, naming the field', () => {
    const broken = { ...template, formats: { square: { sections: { missing: { remove: true } } } } };
    const result = applyComposeFormat({ template: broken, format: 'square' as const });

    expect(result).toHaveProperty('isError', true);
    expect(JSON.stringify(result)).toContain('formats.square.sections.missing');
  });

  it('expands repeated sections and scopes with the call values before resolving the format', () => {
    const repeated = {
      global: {
        orientation: 'landscape',
        fields: { rows: { type: 'list', items: { type: 'object', properties: { t: { type: 'text' } } } } },
        scopes: { copy: { defaults: { title: 'DEFAULT' } } },
      },
      sections: [
        {
          name: 'row',
          type: 'color_background',
          repeat: { over: 'rows' },
          options: { backgroundColor: '#000000', duration: 1, note: '{{ item.t }}' },
        },
        {
          name: 'end',
          type: 'color_background',
          options: { backgroundColor: '#000000', duration: 1, note: '{{ copy.title }}' },
        },
      ],
    };
    const result = applyComposeFormat({
      template: repeated,
      format: 'portrait' as const,
      fields: { rows: [{ t: 'A' }, { t: 'B' }], title: 'MINE' },
    });

    expect(result).not.toHaveProperty('isError');

    const sections = (result as { template: { sections: { options: { note: string } }[] } }).template.sections;

    expect(sections.map((section) => section.options.note)).toEqual(['A', 'B', 'MINE']);
  });

  it('accepts only the three formats', () => {
    expect(formatArg.safeParse('square').success).toBe(true);
    expect(formatArg.safeParse('vertical').success).toBe(false);
  });
});

describe('compose_video resolution', () => {
  const revisionOf = () => 'rev';

  it('sets global.resolution on the template that renders, over the authored one', () => {
    const authored = { ...template, global: { ...template.global, resolution: '720p' } };
    const result = prepareComposeTemplate({ template: authored, resolution: '1080p' as const }, revisionOf) as {
      template: Record<string, any>;
    };

    expect(result.template.global).toMatchObject({ orientation: 'landscape', resolution: '1080p' });
    expect(authored.global.resolution).toBe('720p');
  });

  it('applies on top of the resolved format', () => {
    const result = prepareComposeTemplate(
      { template, format: 'portrait' as const, resolution: '1080p' as const },
      revisionOf
    ) as { template: Record<string, any> };

    expect(result.template.global).toMatchObject({ orientation: 'portrait', resolution: '1080p' });
  });

  it('leaves the template alone without a resolution', () => {
    const plain = { template: { sections: [] } };

    expect(prepareComposeTemplate(plain, revisionOf)).toBe(plain);
  });

  it('accepts 720p, 1080p and 4k at the schema (4k fails validation, not the argument)', () => {
    expect(resolutionArg.safeParse('1080p').success).toBe(true);
    expect(resolutionArg.safeParse('4k').success).toBe(true);
    expect(resolutionArg.safeParse('8k').success).toBe(false);
  });
});
