import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  TemplateValidator,
  contentJsonSchema,
  expandSectionsSafe,
  nodeGeometryWarnings,
  nodeLabelFit,
  resolveTemplate,
} from 'ffmpeg-video-composer';
import { APP_PARTIALS } from '../src/partials';

// The evidence video is a sequence the author composes: the intro card, the viewports, any sections the content
// adds, the synthesis when a recap helps, and the outro. `sections` places each entry at an anchor, `intro`, a
// viewport name or `end`, as a house card (the synthesis card's partial and frame) or as any template section.

type Bag = Record<string, any>;
type ShellId = 'evidence' | 'evidence-dark' | 'evidence-house';

const here = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(here, '../src/templates/evidence');
const HEAD = path.join(here, 'fixtures/evidence-head');
const SHELLS: ShellId[] = ['evidence', 'evidence-dark', 'evidence-house'];
const read = (file: string): Bag => JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
const template = (id: ShellId): Bag => ({ ...read(`${id}.json`), partials: APP_PARTIALS });
const { $schema: _schema, _note, ...CONTENT } = read('evidence.content.example.json');
const SYNTHESIS = { title: 'In short', points: ['One', 'Two'] };
const PROJECT = { name: 'Shop' };

function expanded(id: ShellId, values: Bag): Bag {
  const result = expandSectionsSafe(template(id), values, { project: PROJECT });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  const { partials: _partials, ...rest } = result.data as Bag;

  return rest;
}

// What the content changes: the sections and the global settings, not the template's meta or field declarations.
const rendered = (descriptor: Bag): string => {
  const { meta: _meta, global, ...rest } = descriptor;
  const { fields: _fields, ...settings } = global;

  return JSON.stringify({ ...rest, global: settings });
};
const names = (descriptor: Bag): string[] => descriptor.sections.map((section: Bag) => section.name);
const errorsOf = (id: ShellId, values: Bag): string[] =>
  (new TemplateValidator().validateTemplate(template(id), { fields: values, project: PROJECT }).errors ?? []).map(
    (error) => `${error.code} ${error.path}`
  );

const card = (title: string, extra: Bag = {}): Bag => ({ title, points: [`${title} point`], ...extra });
const TITLE_SECTION: Bag = {
  name: 'note',
  type: 'color_background',
  options: { duration: 2, backgroundColor: '#141416' },
  titleCard: { headline: { en: 'One more thing' } },
};

describe('evidence sections: nothing added', () => {
  it.each(SHELLS)('%s expands, without sections or synthesis, exactly as before', (id) => {
    const before = JSON.parse(fs.readFileSync(path.join(HEAD, `${id}.plain.json`), 'utf8'));

    expect(rendered(expanded(id, CONTENT))).toBe(rendered(before));
  });

  it.each(SHELLS)('%s expands, with a synthesis and no sections, exactly as before', (id) => {
    const before = JSON.parse(fs.readFileSync(path.join(HEAD, `${id}.synthesis.json`), 'utf8'));

    expect(rendered(expanded(id, { ...CONTENT, synthesis: SYNTHESIS }))).toBe(rendered(before));
  });
});

describe('evidence sections: where each entry lands', () => {
  const sections = [
    { at: 'mobile', card: card('After mobile') },
    { card: card('At the end') },
    { at: 'intro', card: card('Context') },
    { at: 'desktop', card: card('After desktop') },
    { at: 'end', section: TITLE_SECTION },
    { at: 'intro', card: card('More context') },
  ];

  it.each(SHELLS)('%s places them after the intro, after their viewport and at the end, in order', (id) => {
    const out = expanded(id, { ...CONTENT, synthesis: SYNTHESIS, sections });

    expect(names(out)).toEqual([
      'evidence_intro',
      'section2_card',
      'section5_card',
      'compare_desktop',
      'compare_desktop_section3_card',
      'compare_mobile',
      'compare_mobile_section0_card',
      'evidence_synthesis',
      'section1_card',
      'section4_note',
      'evidence_outro',
    ]);
  });

  it.each(SHELLS)('%s draws a card with the synthesis frame and its own copy', (id) => {
    const out = expanded(id, {
      ...CONTENT,
      sections: [{ at: 'intro', card: { title: 'Context', body: 'Why it moved' } }],
    });
    const synthesis = expanded(id, { ...CONTENT, synthesis: SYNTHESIS }).sections.find(
      (section: Bag) => section.name === 'evidence_synthesis'
    );
    const added = out.sections.find((section: Bag) => section.name === 'section0_card');
    const frame = (section: Bag) => section.inputs.find((input: Bag) => input.name === 'card');

    expect(frame(added).options.position).toBe(frame(synthesis).options.position);
    expect(frame(added).width).toBe(frame(synthesis).width);
    expect(frame(added).html).toContain('Context');
    expect(frame(added).html).toContain('Why it moved');
    expect(added.options.duration).toBe(4.5);
  });

  it('lets a card set its own duration', () => {
    const out = expanded('evidence-house', { ...CONTENT, sections: [{ card: card('Hold', { duration: 7 }) }] });

    expect(out.sections.find((section: Bag) => section.name === 'section0_card').options.duration).toBe(7);
  });
});

describe('evidence sections: a template section', () => {
  it.each(SHELLS)('%s inserts it as given, and it validates', (id) => {
    const values = { ...CONTENT, sections: [{ at: 'desktop', section: TITLE_SECTION }] };
    const out = expanded(id, values);
    const inserted = out.sections.find((section: Bag) => section.name === 'compare_desktop_section0_note');

    expect(inserted).toMatchObject({ type: 'color_background', titleCard: TITLE_SECTION.titleCard });
    expect(errorsOf(id, values)).toEqual([]);
  });

  // A value the field refuses is a finding of the field (global.fields.sections), whose message names its place.
  const refusal = (values: Bag): string[] =>
    (
      new TemplateValidator().validateTemplate(template('evidence-house'), { fields: values, project: PROJECT })
        .errors ?? []
    )
      .filter((error) => error.code === 'field_type_mismatch' && error.path === 'global.fields.sections')
      .map((error) => error.message);

  it('refuses a section the engine schema refuses, at its place in the content', () => {
    const broken = { ...TITLE_SECTION, options: { duration: 'soon', backgroundColor: '#141416' } };

    expect(refusal({ ...CONTENT, sections: [{ section: broken }] })).toEqual([
      expect.stringContaining('sections[0].section.options.duration'),
    ]);
  });

  it('refuses a partial or a remote url from the content', () => {
    const partial = { type: 'partial', ref: 'evidence-cards' };
    const remote = { ...TITLE_SECTION, type: 'image_background', url: 'https://example.test/a.png' };

    expect(refusal({ ...CONTENT, sections: [{ section: partial }] })).toEqual([
      expect.stringContaining('sections[0].section.type: a partial'),
    ]);
    expect(refusal({ ...CONTENT, sections: [{ section: remote }] })).toEqual([
      expect.stringContaining('sections[0].section.url: names a remote resource'),
    ]);
  });
});

describe('evidence sections: what is refused', () => {
  it.each(SHELLS)('%s refuses an anchor that names no viewport', (id) => {
    expect(errorsOf(id, { ...CONTENT, sections: [{ at: 'tablet', card: card('Lost') }] })).toContain(
      'evidence_section_anchor_unknown sections[0].at'
    );
  });

  it.each([
    ['title', { title: 'A'.repeat(41) }],
    ['points[0]', { title: 'A', points: ['B'.repeat(91)] }],
    ['body', { title: 'A', body: 'C'.repeat(141) }],
  ])('refuses a card %s longer than the synthesis copy limits', (key, long) => {
    const errors = new TemplateValidator().validateTemplate(template('evidence-house'), {
      fields: { ...CONTENT, sections: [{ card: long }] },
      project: PROJECT,
    }).errors;

    expect((errors ?? []).map((error) => error.message)).toEqual([
      expect.stringContaining(`sections[0].card.${key}: `),
    ]);
  });

  // A body takes the room of two points: the card frame holds three long points, or one and a body.
  const POINT = 'Wide copy '.repeat(9).trim();
  const BODY = 'Wide copy '.repeat(14).trim();

  it('measures a card in the fonts it draws: copy past its frame fails html_text_overflow at its content path', async () => {
    const fit = await nodeLabelFit(template('evidence-house'), {
      fields: { ...CONTENT, sections: [{ card: { title: 'Too much', points: [POINT, POINT, POINT], body: BODY } }] },
      project: PROJECT,
    });

    expect(fit.errors.map((error) => `${error.code} ${error.path}`)).toEqual([
      'html_text_overflow sections[0].card.title',
    ]);
    expect(
      errorsOf('evidence-house', {
        ...CONTENT,
        sections: [{ card: { title: 'Too much', points: [POINT, POINT, POINT], body: BODY } }],
      })
    ).toContain('evidence_section_card_full sections[0].card');
  });

  it.each(SHELLS)('%s holds the longest copy: one long point and a body, or three long points', async (id) => {
    const longest = { title: 'What changed and what to check in review', points: [POINT], body: BODY };
    const values = {
      ...CONTENT,
      sections: [{ card: longest }, { card: { ...longest, points: [POINT, POINT, POINT], body: undefined } }],
    };
    const fit = await nodeLabelFit(template(id), { fields: values, project: PROJECT });
    const resolved = resolveTemplate(template(id), values).descriptor as Parameters<typeof nodeGeometryWarnings>[0];
    const overflow = (await nodeGeometryWarnings(resolved)).filter((warning) => warning.code === 'html_overflow');

    expect(fit.errors.map((error) => `${error.code} ${error.path}`)).toEqual([]);
    expect(overflow).toEqual([]);
  });
});

describe('evidence sections: the content schema', () => {
  it.each(SHELLS)('%s declares sections, its anchor, its card and its section, each described', (id) => {
    const schema = contentJsonSchema(read(`${id}.json`)) as Bag;
    const sections = schema.properties.sections;
    const entry = sections.items.properties;

    expect(sections).toMatchObject({ type: 'array', description: expect.stringContaining('anchor') });
    expect(entry.at).toMatchObject({ type: 'string', default: 'end', description: expect.stringContaining('intro') });
    expect(entry.card).toMatchObject({ type: 'object', description: expect.any(String) });
    expect(entry.card.properties.points).toMatchObject({ maxItems: 3, items: { maxLength: 90 } });
    expect(entry.section).toMatchObject({ type: 'object', required: ['type'], description: expect.any(String) });
  });

  it('ships the published content schema with sections', () => {
    expect(read('evidence.content.schema.json').properties.sections.items.properties).toHaveProperty('section');
  });
});
