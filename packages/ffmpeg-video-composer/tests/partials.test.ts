import { describe, it, expect } from 'vitest';
import type { TemplateDescriptor } from '@/core/types';
import { expandPartials, expandPartialsSafe } from '@/core/partials';
import { TemplateValidator } from '@/services/TemplateValidator';

// The engine owns only the generic expansion mechanism: the registry of available partials travels in
// `descriptor.partials` (a catalog like @leclap/creative-kit merges its shared partials in before
// compiling). Inline partials (`{ type:'partial', sections }`) need no registry at all.

// expandPartials is typed against the schema-inferred descriptor; bridge the loosely-typed fixtures.
type Descriptor = Parameters<typeof expandPartials>[0];

const withPartials = (partials: unknown[], sections: unknown[]): Descriptor =>
  ({ partials, sections }) as unknown as Descriptor;

describe('expandPartials (engine mechanism)', () => {
  it('replaces a { type:"partial", ref } section with the referenced partial sections from descriptor.partials', () => {
    const descriptor = withPartials(
      [{ id: 'bumper', sections: [{ name: 'logo', type: 'project_video' }] }],
      [
        { name: 'b', type: 'partial', ref: 'bumper' },
        { name: 'q1', type: 'form' },
      ]
    );

    const sections = expandPartials(descriptor).sections ?? [];

    expect(sections.map((s) => s.type)).toEqual(['project_video', 'form']);
    expect(sections[0]?.name).toBe('logo');
  });

  it('expands an inline partial (sections) with no registry', () => {
    const descriptor = {
      sections: [{ type: 'partial', sections: [{ name: 'inline', type: 'form' }] }],
    } as unknown as Descriptor;

    const sections = expandPartials(descriptor).sections ?? [];

    expect(sections.map((s) => s.name)).toEqual(['inline']);
  });

  it('throws on a non-empty unknown partial ref', () => {
    const descriptor = withPartials([], [{ name: 'x', type: 'partial', ref: 'does-not-exist' }]);

    expect(() => expandPartials(descriptor)).toThrow(/does-not-exist/);
  });

  it('tolerates a malformed non-array `sections` without throwing (returns it unchanged)', () => {
    // A descriptor whose `sections` is a non-array (e.g. a string) must not crash `.some()` — the
    // engine's lenient compile() path normalizes it to "no sections" downstream rather than throwing.
    const stringSections = { sections: 'nope' } as unknown as Descriptor;
    expect(() => expandPartials(stringSections)).not.toThrow();
    expect(expandPartials(stringSections)).toBe(stringSections);

    const noSections = {} as Descriptor;
    expect(() => expandPartials(noSections)).not.toThrow();
    expect(expandPartials(noSections)).toBe(noSections);
  });

  it('drops an unconfigured (empty-ref) partial instead of throwing, keeping the other sections', () => {
    const descriptor = withPartials(
      [],
      [
        { name: 'clip', type: 'video' },
        { name: 'todo', type: 'partial', ref: '' },
      ]
    );

    expect(expandPartials(descriptor).sections).toEqual([{ name: 'clip', type: 'video' }]);
  });

  it('returns the descriptor unchanged when there are no partials (idempotent)', () => {
    const descriptor = { sections: [{ name: 'v', type: 'video' }] } as unknown as Descriptor;

    expect(expandPartials(descriptor)).toEqual(descriptor);
    expect(expandPartials(expandPartials(descriptor))).toEqual(descriptor);
  });

  it('applies an optional name prefix so the same partial can be used more than once', () => {
    const descriptor = withPartials(
      [{ id: 'bumper', sections: [{ name: 'logo', type: 'project_video' }] }],
      [{ name: 'intro', type: 'partial', ref: 'bumper', prefix: 'intro_' }]
    );

    expect(expandPartials(descriptor).sections?.[0]?.name).toBe('intro_logo');
  });

  it('substitutes {{ variable }} placeholders, ref overrides over partial defaults', () => {
    const descriptor = withPartials(
      [
        {
          id: 'card',
          variables: { optionA: 'THIS', optionB: 'THAT', conjunction: 'OR' },
          sections: [{ name: 'card', type: 'form', title: { en: '{{ optionA }} {{ conjunction }} {{ optionB }}' } }],
        },
      ],
      [{ type: 'partial', ref: 'card', prefix: 'q1_', variables: { optionA: 'Tea', optionB: 'Coffee' } }]
    );

    const out = expandPartials(descriptor);
    const json = JSON.stringify(out.sections);

    expect(json).toContain('Tea'); // ref override
    expect(json).toContain('Coffee'); // ref override
    expect(json).toContain('OR'); // partial default kept
    expect(json).not.toMatch(/\{\{\s*\w+\s*\}\}/); // nothing left unsubstituted
    expect(out.sections?.[0]?.name).toBe('q1_card');
  });
});

describe('expandPartialsSafe', () => {
  it('passes non-objects through untouched', () => {
    expect(expandPartialsSafe(null)).toEqual({ ok: true, data: null });
    expect(expandPartialsSafe(42)).toEqual({ ok: true, data: 42 });
  });

  it('turns an unknown-ref throw into a structured error', () => {
    const result = expandPartialsSafe(withPartials([], [{ name: 'x', type: 'partial', ref: 'nope' }]));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('unknown_partial');
    }
  });
});

describe('TemplateValidator + partials', () => {
  it('expands a partial before schema validation and returns the expanded descriptor', () => {
    const descriptor = {
      partials: [{ id: 'bumper', sections: [{ name: 'logo', type: 'project_video' }] }],
      global: { orientation: 'landscape' },
      sections: [
        { name: 'b', type: 'partial', ref: 'bumper' },
        { name: 'form_1', type: 'form', options: { fields: [] } },
      ],
    };

    const result = new TemplateValidator().validateTemplate(descriptor);

    expect(result.success).toBe(true);
    const data = result.data as TemplateDescriptor | undefined;
    expect(data?.sections?.[0]?.type).toBe('project_video');
  });

  it('rejects an unknown partial ref with a clean error (not a crash)', () => {
    const result = new TemplateValidator().validateTemplate({
      partials: [],
      sections: [{ name: 'x', type: 'partial', ref: 'no-such-partial' }],
    });

    expect(result.success).toBe(false);
    expect(result.errors?.some((e) => e.message.includes('no-such-partial'))).toBe(true);
  });
});

describe('expandPartials nesting', () => {
  it('expands a partial that includes another partial', () => {
    const descriptor = withPartials(
      [
        { id: 'outer', sections: [{ name: 'o', type: 'partial', ref: 'inner' }] },
        { id: 'inner', sections: [{ name: 'logo', type: 'project_video' }] },
      ],
      [{ name: 'root', type: 'partial', ref: 'outer' }]
    );

    const expanded = expandPartials(descriptor);

    expect(expanded.sections).toEqual([{ name: 'logo', type: 'project_video' }]);
  });

  it('fails loudly on a partial that includes itself', () => {
    const descriptor = withPartials(
      [{ id: 'loop', sections: [{ name: 'again', type: 'partial', ref: 'loop' }] }],
      [{ name: 'root', type: 'partial', ref: 'loop' }]
    );

    expect(() => expandPartials(descriptor)).toThrow(/Cyclic template partial/);
  });
});

describe('typed partial variables', () => {
  const expand = (variables: Record<string, unknown>, section: unknown, refVariables?: Record<string, unknown>) =>
    expandPartials(
      withPartials(
        [{ id: 'p', variables, sections: [section] }],
        [{ type: 'partial', ref: 'p', ...(refVariables && { variables: refVariables }) }]
      )
    ).sections?.[0] as unknown as Record<string, unknown>;

  it('puts a number, a boolean, a list or an object where a whole-string placeholder stands', () => {
    const out = expand(
      { seconds: 6, on: true, rect: [1, 2, 3, 4], hold: { at: 1.7, for: 2.4 } },
      { name: 's', options: { duration: '{{ seconds }}', on: '{{ on }}' }, rect: '{{ rect }}', hold: '{{ hold }}' }
    );

    expect(out).toMatchObject({
      options: { duration: 6, on: true },
      rect: [1, 2, 3, 4],
      hold: { at: 1.7, for: 2.4 },
    });
  });

  it('lets a ref override a typed default with another type of value', () => {
    const out = expand({ hold: { at: 1, for: 2 } }, { name: 's', hold: '{{ hold }}' }, { hold: { at: 3, for: 4 } });

    expect(out.hold).toEqual({ at: 3, for: 4 });
  });

  it('drops the key or the list item whose whole value is a null variable', () => {
    const out = expand(
      { focus: null, frame: null, keep: 'x' },
      { name: 's', focus: '{{ focus }}', keep: '{{ keep }}', list: ['{{ frame }}', 'a'] }
    );

    expect(out).toEqual({ name: 's', keep: 'x', list: ['a'] });
  });

  it('writes a scalar inside a longer string and leaves a list or an object as written', () => {
    const out = expand(
      { n: 2.4, nothing: null, hold: { at: 1 } },
      { name: 's', a: 'cue:hold + {{ n }}', b: 'x{{ nothing }}y', c: 'z {{ hold }}' }
    );

    expect(out).toMatchObject({ a: 'cue:hold + 2.4', b: 'xy', c: 'z {{ hold }}' });
  });

  it('fills the placeholders a typed default holds from the other variables', () => {
    const out = expand(
      { thickness: 4, color: '#fff', frame: { type: 'frame', thickness: '{{ thickness }}', color: '{{ color }}' } },
      { name: 's', graphics: ['{{ frame }}'] },
      { thickness: 6 }
    );

    expect(out.graphics).toEqual([{ type: 'frame', thickness: 6, color: '#fff' }]);
  });

  it('never re-scans a string value, and survives a typed default that names itself', () => {
    const out = expand(
      { text: '{{ other }}', other: 'boom', self: { again: '{{ self }}' } },
      { name: 's', t: '{{ text }}', s: '{{ self }}' }
    );

    expect(out).toMatchObject({ t: '{{ other }}', s: { again: '{{ self }}' } });
  });
});

describe('typed partial variables: paths and markup', () => {
  const expand = (variables: Record<string, unknown>, section: unknown) =>
    expandPartials(withPartials([{ id: 'p', variables, sections: [section] }], [{ type: 'partial', ref: 'p' }]))
      .sections?.[0] as unknown as Record<string, unknown>;

  it('reads a value inside a list or an object variable by its path', () => {
    const out = expand(
      { hold: { at: 1.7, for: 2.4 }, size: [592, 444] },
      { name: 's', at: '{{ hold.at }}', width: '{{ size.0 }}', until: 'cue:hold + {{ hold.for }}' }
    );

    expect(out).toMatchObject({ at: 1.7, width: 592, until: 'cue:hold + 2.4' });
  });

  it('leaves a path nothing answers, and drops the slot of a path into null', () => {
    const out = expand(
      { hold: null, size: [1] },
      { name: 's', a: '{{ size.3 }}', b: '{{ hold.at }}', c: 'x {{ hold.at }}' }
    );

    expect(out).toEqual({ name: 's', a: '{{ size.3 }}', c: 'x ' });
  });
});

describe('partial variants', () => {
  const partial = {
    id: 'p',
    variables: { size: [960, 384], lines: 1, title: 'x' },
    variants: { portrait: { size: [640, 560], lines: 2 } },
    sections: [{ name: 's', size: '{{ size }}', lines: '{{ lines }}', title: '{{ title }}' }],
  };
  const expand = (ref: Record<string, unknown>) =>
    expandPartialsSafe(withPartials([partial], [{ type: 'partial', ref: 'p', ...ref }]));

  it('lays a named variant of the partial over its defaults, under the variables of the ref', () => {
    const result = expand({ variant: 'portrait', variables: { lines: 3, title: 't' } });

    expect(result.ok && (result.data as Descriptor).sections?.[0]).toMatchObject({
      size: [640, 560],
      lines: 3,
      title: 't',
    });
  });

  it('expands with the defaults when the ref names no variant', () => {
    const result = expand({});

    expect(result.ok && (result.data as Descriptor).sections?.[0]).toMatchObject({ size: [960, 384], lines: 1 });
  });

  it('refuses a variant the partial does not have, naming the ones it has', () => {
    const result = expand({ variant: 'square' });

    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatchObject({ code: 'partial_unknown_variant', path: 'sections[0].variant' });
    expect(!result.ok && result.error.hint).toContain('portrait');
  });

  it('accepts variants in the schema of a partial and variant on a ref', () => {
    const validator = new TemplateValidator();
    const result = validator.validateTemplate({
      global: { orientation: 'landscape', musicEnabled: false },
      partials: [
        {
          id: 'p',
          variables: { seconds: 2 },
          variants: { long: { seconds: 4 } },
          sections: [{ name: 's', type: 'color_background', options: { duration: '{{ seconds }}' } }],
        },
      ],
      sections: [{ type: 'partial', ref: 'p', variant: 'long' }],
    } as never);

    expect(result.success, validator.getValidationSummary(result)).toBe(true);
  });
});
