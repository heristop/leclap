import { describe, expect, it } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import { declaredFields } from '@/core/fields/declared';
import { declaredFormats } from '@/core/formats/resolve';
import type { TemplateDescriptor } from '@/core/types';
import type { TemplateDescriptor as ValidatedDescriptor } from '@/schemas/template.schemas';
import { TemplateValidator } from '@/services/TemplateValidator';
import {
  compiledDescriptorGraph,
  FIELDS,
  type GoldenProfile,
  readTemplate,
  withDryRunFFmpeg,
  withKitPartials,
} from './fixtures/golden-graph';

// The optional parts of the bundled templates (issue #246): each is gated on a toggle field, an enum
// `on`/`off` defaulting to `on`, read by `"$when": "<field>=on"`. At the default the graph is the template's
// graph before the gates; switched off, the part is gone and the template still compiles. Every
// compile here carries the creative-kit partials, as the apps do (the goldens do not, so they never expand the
// logo sting or the flash cards).

withDryRunFFmpeg('optional-parts');

const GATES = [
  { id: 'fast-curious', field: 'logo_sting', gone: 'logo_bumper' },
  { id: 'interview', field: 'logo_sting', gone: 'logo_bumper' },
  { id: 'photo-backdrop', field: 'logo_sting', gone: 'logo_bumper' },
  { id: 'present-yourself', field: 'logo_sting', gone: 'logo_bumper' },
  { id: 'fast-curious', field: 'end_card', gone: 'outro' },
  { id: 'product-launch', field: 'end_card', gone: 'outro' },
  { id: 'square-promo', field: 'end_card', gone: 'outro' },
  { id: 'web-app-promo', field: 'end_card', gone: 'outro' },
  { id: 'fast-curious', field: 'round_3', gone: 'video_3' },
] as const;

const GATED_TEMPLATES = [
  'fast-curious',
  'interview',
  'photo-backdrop',
  'present-yourself',
  'product-launch',
  'square-promo',
  'web-app-promo',
];

type Answers = Readonly<Record<string, string>>;

function kit(id: string): TemplateDescriptor {
  return withKitPartials(readTemplate(id));
}

function sectionNames(id: string, fields: Answers): string[] {
  const expanded = expandSectionsSafe(kit(id), fields);

  expect(expanded.ok, JSON.stringify(expanded.ok || expanded.error)).toBe(true);

  if (!expanded.ok) return [];

  return ((expanded.data as TemplateDescriptor).sections ?? []).flatMap((section) => section.name ?? []);
}

// The template as it was before its optional parts were gated: no `global.fields`, no `$when` anywhere.
function ungated(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(ungated);

  if (typeof node !== 'object' || node === null) return node;

  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => key !== '$when')
      .map(([key, value]) => [key, ungated(value)])
  );
}

function withoutFields(template: TemplateDescriptor): TemplateDescriptor {
  const { fields: _fields, ...global } = template.global as TemplateDescriptor['global'] & { fields?: unknown };

  return { ...template, global } as TemplateDescriptor;
}

function graph(
  id: string,
  fields: Answers = {},
  overrides: Record<string, unknown> = {},
  profile: GoldenProfile = 'node'
) {
  return compiledDescriptorGraph(kit(id), profile, { ...FIELDS, ...fields }, id, overrides);
}

function todayGraph(
  id: string,
  fields: Answers = {},
  profile: GoldenProfile = 'node',
  overrides: Record<string, unknown> = {}
) {
  const today = withKitPartials(ungated(withoutFields(readTemplate(id))) as TemplateDescriptor);

  return compiledDescriptorGraph(today, profile, { ...FIELDS, ...fields }, `${id} (ungated)`, overrides);
}

describe('optional parts of the bundled templates', () => {
  it.each(GATES)('$id declares $field as an on/off toggle defaulting to on', ({ id, field }) => {
    const spec = declaredFields(readTemplate(id).global).find((f) => f.name === field);

    expect(spec).toMatchObject({ type: 'enum', options: ['on', 'off'], default: 'on' });
    expect(Object.keys((spec as { label?: object }).label ?? {}).sort()).toEqual(['de', 'en', 'es', 'fr', 'it', 'pt']);
  });

  it.each(GATED_TEMPLATES.flatMap((id) => (['node', 'device'] as const).map((profile) => ({ id, profile }))))(
    '$id ($profile): the default graph equals the graph before the gates',
    async ({ id, profile }) => {
      expect(await graph(id, {}, {}, profile)).toBe(await todayGraph(id, {}, profile));
    },
    60000
  );

  it.each(GATES)(
    '$id: explicit $field=on equals the default graph',
    async ({ id, field }) => {
      expect(await graph(id, { [field]: 'on' })).toBe(await graph(id));
    },
    60000
  );

  it.each(GATES)(
    '$id: $field=off drops $gone and still compiles',
    async ({ id, field, gone }) => {
      expect(sectionNames(id, FIELDS)).toContain(gone);
      expect(sectionNames(id, { ...FIELDS, [field]: 'off' })).not.toContain(gone);
      expect(await graph(id, { [field]: 'off' })).not.toBe(await graph(id));
    },
    60000
  );

  it('fast-curious: round_3=off also drops the third flash card', () => {
    const names = sectionNames('fast-curious', { ...FIELDS, round_3: 'off' });

    expect(names.filter((name) => name.startsWith('q3_'))).toEqual([]);
    expect(sectionNames('fast-curious', FIELDS).some((name) => name.startsWith('q3_'))).toBe(true);
  });

  // The gates of templates composed for several formats (present-yourself: its portrait format patches the
  // logo_bumper section, a patch skipped when the sting is off).
  const FORMAT_GATES = GATES.filter(({ id }) => readTemplate(id).formats !== undefined);

  it('a gated template composed for several formats is covered', () => {
    expect(FORMAT_GATES.map(({ id }) => id)).toContain('present-yourself');
  });

  it.each(FORMAT_GATES)(
    '$id compiles every format it declares with $field=off',
    async ({ id, field }) => {
      const formats = declaredFormats(readTemplate(id));

      expect(formats.length).toBeGreaterThan(1);

      for (const format of formats) {
        expect(await graph(id, { [field]: 'off' }, { format })).not.toBe(await graph(id, {}, { format }));
      }
    },
    120000
  );

  it.each(FORMAT_GATES)(
    '$id: the default graph of every format equals the graph before the gates',
    async ({ id }) => {
      for (const format of declaredFormats(readTemplate(id))) {
        for (const profile of ['node', 'device'] as const) {
          expect(await graph(id, {}, { format }, profile)).toBe(await todayGraph(id, {}, profile, { format }));
        }
      }
    },
    120000
  );

  it('square-promo: an empty subtitle drops the subtitle drawtext', async () => {
    const subtitle = `drawtext=text='${FIELDS.form_1_subtitle}':fontfile='$BUILD/fonts/Oswald.ttf':fontsize=32`;
    const empty = `drawtext=text='':fontfile='$BUILD/fonts/Oswald.ttf':fontsize=32`;

    expect(await graph('square-promo')).toContain(subtitle);

    const withoutSubtitle = await graph('square-promo', { form_1_subtitle: '' });

    expect(withoutSubtitle).not.toContain(subtitle);
    expect(withoutSubtitle).not.toContain(empty);
  }, 60000);

  it.each([`a:b`, `50%{pts}`, `it's`, `back\\slash`, `a&b<c>`])(
    'declaring form_1_subtitle keeps the graph for tricky values (%s)',
    async (value) => {
      const fields = { form_1_subtitle: value };

      expect(await graph('square-promo', fields)).toBe(await todayGraph('square-promo', fields));
    },
    60000
  );

  it.each(GATED_TEMPLATES)('%s validates with no field_unused, section_when_unknown or field_undefined', (id) => {
    const template = kit(id);
    const validator = new TemplateValidator();
    const result = validator.validateTemplate(template);

    expect(result.errors ?? []).toEqual([]);
    expect(result.success).toBe(true);

    const codes = validator
      .getFieldWarnings(template as unknown as ValidatedDescriptor, FIELDS)
      .map((warning) => warning.code);

    expect(codes.filter((code) => ['field_unused', 'section_when_unknown', 'field_undefined'].includes(code))).toEqual(
      []
    );
  });
});
