import type { Template, Project } from '@/src/types';
import { compileTemplate } from '@/src/features/templates/detail/compile-template';

const content = (obj: unknown): Template['content'] => obj as Template['content'];
const formData = (obj: Record<string, string>): Project['formData'] => obj as Project['formData'];

describe('compileTemplate', () => {
  it('substitutes every occurrence of a placeholder', () => {
    const out = compileTemplate(content({ a: '{{ name }}', b: ['{{ name }}'] }), formData({ name: 'Ada' }));
    expect(out).toEqual({ a: 'Ada', b: ['Ada'] });
  });

  it('leaves the source object untouched (deep clone)', () => {
    const src = content({ a: '{{ name }}' });
    compileTemplate(src, formData({ name: 'Ada' }));
    expect(src).toEqual({ a: '{{ name }}' });
  });

  it('escapes special characters in the key so it cannot inject a pattern', () => {
    const out = compileTemplate(content({ a: '{{ a.b }}', b: '{{ axb }}' }), formData({ 'a.b': 'ok' }));
    // Only the exact `a.b` placeholder is replaced — the regex-meta `.` must not match `axb`.
    expect(out).toEqual({ a: 'ok', b: '{{ axb }}' });
  });

  it('leaves unknown placeholders in place', () => {
    const out = compileTemplate(content({ a: '{{ missing }}' }), formData({}));
    expect(out).toEqual({ a: '{{ missing }}' });
  });

  it('inserts values containing $-sequences literally, not as replacement patterns', () => {
    // `$&`, `$1`, `` $` `` are String.prototype.replace special patterns; they must land verbatim.
    const out = compileTemplate(content({ a: '{{ name }}' }), formData({ name: 'price $& $1 $`' }));
    expect(out).toEqual({ a: 'price $& $1 $`' });
  });

  it('keeps the JSON valid when a value contains quotes or newlines', () => {
    const value = 'she said "hi"\nthen left \\ ok';
    const out = compileTemplate(content({ a: '{{ name }}' }), formData({ name: value }));
    expect(out).toEqual({ a: value });
  });

  it('expands the authored template with the answers, so a partial that escapes its values draws the answer', () => {
    const authored = content({
      global: { orientation: 'landscape', fields: { headline: { type: 'text' } } },
      partials: [
        {
          id: 'card',
          description: 'A card',
          escape: true,
          sections: [
            {
              name: 'card',
              type: 'color_background',
              options: { duration: 1, backgroundColor: '#000000' },
              html: [{ html: '<p>{{ title }}</p>' }],
            },
          ],
        },
      ],
      sections: [{ type: 'partial', ref: 'card', variables: { title: '{{ headline }}' } }],
    });
    const out = compileTemplate(content({}), formData({ headline: 'Launch day' }), authored) as {
      sections: Array<{ html: Array<{ html: string }> }>;
    };

    expect(out.sections[0].html[0].html).toBe('<p>Launch day</p>');
  });

  it('hands the expansion a list answer parsed, so a repeat over it expands', () => {
    const authored = content({
      global: { orientation: 'landscape', fields: { rows: { type: 'list', items: { type: 'text' } } } },
      sections: [
        {
          name: 'row',
          type: 'color_background',
          repeat: { over: 'rows' },
          caption: { text: { en: '{{ item }}' } },
          options: { duration: 1, backgroundColor: '#000000' },
        },
      ],
    });
    const out = compileTemplate(content({}), formData({ rows: '["x","y"]' }), authored) as {
      sections: Array<{ caption: { text: { en: string } } }>;
    };

    expect(out.sections.map((section) => section.caption.text.en)).toEqual(['x', 'y']);
  });

  it('refuses to compile when the authored template cannot expand, naming the cause', () => {
    const authored = content({ global: { orientation: 'landscape' }, sections: [{ type: 'partial', ref: 'gone' }] });

    expect(() => compileTemplate(content({ sections: [] }), formData({}), authored)).toThrow(/gone/);
  });
});
