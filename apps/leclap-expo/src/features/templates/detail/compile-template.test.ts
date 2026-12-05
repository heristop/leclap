import type { Template, Project } from '@/src/types';
import { compileTemplate } from '@/src/features/templates/detail/compile-template';
import { renderAnswers } from '@/src/features/templates/detail/section-status';
import { buildCatalog } from '@/src/templates/catalog';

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

  it('reads a blank answer as the field default, as the engine does, instead of writing it empty', () => {
    const authored = content({
      global: {
        orientation: 'landscape',
        fields: {
          headline: { type: 'text', default: 'Hello' },
          count: { type: 'number', default: 3 },
          note: { type: 'text', required: false },
        },
      },
      sections: [
        {
          name: 'card',
          type: 'color_background',
          caption: { text: { en: '{{ headline }} / {{ count }} / {{ note }}' } },
          options: { duration: 1, backgroundColor: '#000000' },
        },
      ],
    });
    const out = compileTemplate(content({}), formData({ headline: '  ', count: '', note: '' }), authored) as {
      sections: Array<{ caption: { text: { en: string } } }>;
    };

    expect(out.sections[0].caption.text.en).toBe('Hello / 3 / ');
  });

  it('refuses to compile when the authored template cannot expand, naming the cause', () => {
    const authored = content({ global: { orientation: 'landscape' }, sections: [{ type: 'partial', ref: 'gone' }] });

    expect(() => compileTemplate(content({ sections: [] }), formData({}), authored)).toThrow(/gone/);
  });

  describe('toggles', () => {
    const fc = buildCatalog([]).find((t) => t.id === 'fast-curious')!;
    const answers = { form_1_firstname: 'Ada' };
    const names = (out: Record<string, unknown>) => (out.sections as Array<{ name?: string }>).map((s) => s.name);
    const filmed = (...clips: string[]) =>
      Object.fromEntries(clips.map((name) => [name, { path: `/${name}.mp4` }])) as unknown as Project['recordedVideos'];
    const projectWith = (over: Partial<Project>): Project =>
      ({ formData: answers, recordedVideos: filmed('video_1', 'video_2', 'video_3'), ...over }) as unknown as Project;

    it('drops round 3 when round_3 is off', () => {
      const out = compileTemplate(fc.content, formData({ ...answers, round_3: 'off' }), fc.authored);

      expect(names(out)).not.toContain('video_3');
      expect(names(out)).toContain('video_2');
    });

    it('keeps every section at the default toggles', () => {
      const out = compileTemplate(fc.content, formData(answers), fc.authored);

      expect(names(out)).toEqual(names(fc.content as Record<string, unknown>));
    });

    it('drops the optional clip nobody filmed, through the resolved answers', () => {
      const p = projectWith({ recordedVideos: filmed('video_1', 'video_2') });
      const out = compileTemplate(fc.content, renderAnswers(fc, p), fc.authored);

      expect(renderAnswers(fc, p).round_3).toBe('off');
      expect(names(out)).not.toContain('video_3');
    });

    it('keeps a filmed optional clip at the default answer', () => {
      const p = projectWith({});

      expect(names(compileTemplate(fc.content, renderAnswers(fc, p), fc.authored))).toContain('video_3');
    });

    it('drops a middle optional clip and leaves the later clips by name', () => {
      const authored = content({
        global: {
          orientation: 'landscape',
          fields: { middle: { type: 'enum', options: ['on', 'off'], default: 'on' } },
        },
        sections: [
          { name: 'video_1', type: 'project_video', options: {} },
          { name: 'video_2', type: 'project_video', options: {}, $when: 'middle=on' },
          { name: 'video_3', type: 'project_video', options: {} },
        ],
      });
      const template = { content: authored, authored } as unknown as Template;
      const p = projectWith({ formData: {}, recordedVideos: filmed('video_1', 'video_3') });
      const out = compileTemplate(template.content, renderAnswers(template, p), template.authored);

      // The device engine reads each recorded clip by its section name (userVideoPaths), never by position.
      expect(names(out)).toEqual(['video_1', 'video_3']);
    });
  });
});
