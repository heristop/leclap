import { describe, it, expect } from 'vitest';
import type { TemplateDescriptor } from '@/schemas/template.schemas';
import { expandRepeats } from '@/core/repeat';
import { expandSectionsSafe } from '@/core/expand-sections';
import { sectionGate, whenTests, withoutGate, type GateLookup } from '@/core/section-when';
import { BaseTemplateValidator } from '@/services/BaseTemplateValidator';

type Bag = Record<string, unknown>;

const fields = {
  synthesis: { type: 'object', properties: { points: { type: 'list', items: { type: 'text' } } } },
  viewports: {
    type: 'list',
    items: {
      type: 'object',
      properties: {
        name: { type: 'text' },
        mode: { type: 'text' },
        sides: { type: 'list', items: { type: 'object', properties: { capture: { type: 'text' } } } },
      },
    },
  },
};

function template(sections: Bag[], extra: Bag = {}): TemplateDescriptor {
  return {
    global: { fields },
    sections: [{ name: 'intro', type: 'color_background' }, ...sections],
    ...extra,
  } as unknown as TemplateDescriptor;
}

function names(descriptor: unknown): string[] {
  const sections = (descriptor as { sections: Bag[] }).sections;

  return sections.flatMap((section) => {
    if (!Array.isArray(section.sections)) return [String(section.name)];

    return (section.sections as Bag[]).map((inner) => `${String(section.prefix)}:${String(inner.name)}`);
  });
}

const walkPartial = {
  type: 'partial',
  prefix: 'v_{{ item.name }}',
  repeat: { over: 'viewports' },
  sections: [
    { name: 'cmp', type: 'color_background', $when: ['!item.mode=walkthrough'] },
    { name: 'walk', type: 'color_background', $when: ['item.mode=walkthrough'] },
  ],
};

describe('section $when', () => {
  it('keeps a top-level section whose field is set and drops it when the field is empty', () => {
    const descriptor = template([{ name: 'synth', type: 'color_background', $when: ['synthesis'] }]);
    const kept = expandSectionsSafe(descriptor, { synthesis: { points: ['a'] } });

    expect(kept.ok).toBe(true);
    if (!kept.ok) return;

    const sections = (kept.data as unknown as { sections: Bag[] }).sections;

    expect(names(kept.data)).toContain('synth');
    expect(sections.find((section) => section.name === 'synth')).not.toHaveProperty('$when');

    const dropped = expandSectionsSafe(descriptor, {});

    expect(dropped.ok).toBe(true);
    if (!dropped.ok) return;
    expect(names(dropped.data)).not.toContain('synth');
  });

  it('picks the branch of each repeat copy by its item', () => {
    const { descriptor, errors } = expandRepeats(
      template([walkPartial]),
      {
        viewports: [
          { name: 'desktop', mode: 'compare' },
          { name: 'phone', mode: 'walkthrough' },
        ],
      } as never,
      {}
    );

    expect(errors).toEqual([]);
    expect(names(descriptor).filter((name) => name.includes(':'))).toEqual(['v_desktop:cmp', 'v_phone:walk']);
  });

  it('never fills the placeholders of a pruned branch', () => {
    const partial = {
      ...walkPartial,
      sections: [
        {
          name: 'cmp',
          type: 'color_background',
          options: { x: '{{ item.sides.1.capture }}' },
          $when: ['item.sides.1'],
        },
        { name: 'walk', type: 'color_background', $when: ['!item.sides.1'] },
      ],
    };
    const { descriptor, errors } = expandRepeats(
      template([partial]),
      { viewports: [{ name: 'phone', sides: [{ capture: 'a.png' }] }] } as never,
      {}
    );

    expect(errors).toEqual([]);
    expect(JSON.stringify(descriptor)).not.toContain('item.sides.1');
    expect(names(descriptor)).toContain('v_phone:walk');
  });

  it('validates both branches of a template on its own', () => {
    const { descriptor, errors } = expandRepeats(template([walkPartial]), {}, { lenient: true });

    expect(errors).toEqual([]);
    expect(names(descriptor).filter((name) => name.includes(':'))).toEqual(['v_0:cmp', 'v_0:walk']);
    expect(JSON.stringify(descriptor)).not.toContain('$when');
  });

  it('keeps a gate on a nested repeat scope derived from a stand-in item', () => {
    const inner = {
      type: 'partial',
      prefix: 's_{{ side.capture }}',
      repeat: { over: 'item.sides', as: 'side' },
      sections: [{ name: 'only_x', type: 'color_background', $when: ['side.capture=x'] }],
    };
    const outer = { type: 'partial', prefix: 'v', repeat: { over: 'viewports' }, sections: [inner] };
    const { descriptor, errors } = expandRepeats(template([outer]), {}, { lenient: true });

    expect(errors).toEqual([]);
    expect(JSON.stringify(descriptor)).toContain('only_x');
    expect(JSON.stringify(descriptor)).not.toContain('$when');
  });

  it('keeps a gate on a primitive stand-in item', () => {
    const partial = {
      type: 'partial',
      prefix: 'n',
      repeat: { over: 'nums' },
      sections: [{ name: 'three', type: 'color_background', $when: ['item=3'] }],
    };
    const descriptor = {
      global: { fields: { nums: { type: 'list', items: { type: 'number' } } } },
      sections: [partial],
    } as unknown as TemplateDescriptor;
    const result = expandRepeats(descriptor, {}, { lenient: true });

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result.descriptor)).toContain('three');
  });

  it('reports an unknown name on a top-level gate with a suggestion', () => {
    const { errors } = expandRepeats(
      template([{ name: 'synth', type: 'color_background', $when: ['synthesys'] }]),
      {},
      {}
    );

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'section_when_unknown',
      path: 'sections[1].$when',
      suggestion: 'synthesis',
    });
  });

  it('refuses a malformed gate', () => {
    for (const gate of [[], [3]]) {
      const { errors } = expandRepeats(template([{ name: 's', type: 'color_background', $when: gate }]), {}, {});

      expect(errors[0]).toMatchObject({ code: 'section_when_invalid' });
    }
  });

  it('leaves a gate naming a partial variable to the partial pass', () => {
    const partial = {
      type: 'partial',
      ref: 'x',
      sections: [{ name: 'logo', type: 'color_background', $when: ['logoBeat'] }],
    };
    const { descriptor, errors } = expandRepeats(template([partial]), {}, {});
    const inner = ((descriptor.sections as unknown as Bag[])[1].sections as Bag[])[0];

    expect(errors).toEqual([]);
    expect(inner.$when).toEqual(['logoBeat']);
  });

  it('reads item.index as the position of the copy, as a placeholder does', () => {
    const partial = {
      ...walkPartial,
      sections: [
        { name: 'first', type: 'color_background', $when: ['item.index=0'] },
        { name: 'rest', type: 'color_background', $when: ['!item.index=0'] },
      ],
    };
    const { descriptor, errors } = expandRepeats(
      template([partial]),
      { viewports: [{ name: 'desktop' }, { name: 'phone' }] } as never,
      {}
    );

    expect(errors).toEqual([]);
    expect(names(descriptor).filter((name) => name.includes(':'))).toEqual(['v_desktop:first', 'v_phone:rest']);
  });

  it('leaves a gate naming a variable of the inline partial to the partial pass, even when a field shares its name', () => {
    const partial = {
      type: 'partial',
      prefix: 'end_',
      variables: { synthesis: 'brand.png' },
      sections: [{ name: 'card', type: 'color_background', $when: ['synthesis'] }],
    };
    const { descriptor, errors } = expandRepeats(template([partial]), {}, {});

    expect(errors).toEqual([]);
    expect(names(descriptor)).toContain('end_:card');
    expect(((descriptor.sections as unknown as Bag[])[1].sections as Bag[])[0].$when).toEqual(['synthesis']);
  });

  it('accepts $when in the section schema', () => {
    const result = new BaseTemplateValidator().validateTemplate(
      template([{ name: 'synth', type: 'color_background', options: { duration: 1 }, $when: ['synthesis'] }])
    );

    expect(JSON.stringify(result.errors ?? [])).not.toContain('$when');
  });
});

describe('sectionGate', () => {
  const lookup: GateLookup = (name) => {
    if (name === 'a') return { kind: 'value', value: 'x' };

    if (name === 'z') return { kind: 'value', value: '' };

    return { kind: 'unknown' };
  };

  it('applies present, negated and equality tests', () => {
    expect(sectionGate({}, lookup)).toBe('keep');
    expect(sectionGate({ $when: 'a' }, lookup)).toBe('keep');
    expect(sectionGate({ $when: ['a', '!z'] }, lookup)).toBe('keep');
    expect(sectionGate({ $when: ['a=y'] }, lookup)).toBe('drop');
    expect(sectionGate({ $when: ['z'] }, lookup)).toBe('drop');
    expect(sectionGate({ $when: ['nope'] }, lookup)).toBe('unresolved');
    expect(sectionGate({ $when: 'a b' }, lookup)).toHaveProperty('error');
    expect(withoutGate({ name: 'n', $when: 'a' })).toEqual({ name: 'n' });
  });
});

describe('whenTests', () => {
  it('parses name, !name and name=value, and refuses a malformed gate', () => {
    expect(whenTests(['end_card=on', '!price'])).toEqual([
      { not: false, name: 'end_card', expected: 'on' },
      { not: true, name: 'price', expected: undefined },
    ]);
    expect(whenTests('a b')).toBeUndefined();
    expect(whenTests([])).toBeUndefined();
  });
});
