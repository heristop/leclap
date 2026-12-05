// Section and partial-ref `$when` gates have no editor control: opening a folded template in the builder and
// saving it must keep its toggles.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildDescriptor, toEditorState, type TemplateDescriptor } from '../src/editor/templateEditorModel';

function load(name: string): TemplateDescriptor {
  return JSON.parse(readFileSync(new URL(`../src/templates/${name}.json`, import.meta.url), 'utf8'));
}

function roundTrip(source: TemplateDescriptor): Record<string, any> {
  return buildDescriptor(
    toEditorState({ id: 't', name: 'When', description: '', orientation: 'landscape', descriptor: source })
  ) as Record<string, any>;
}

function gates(descriptor: Record<string, any>): Array<[string, unknown]> {
  return descriptor.sections
    .filter((section: Record<string, unknown>) => section.$when !== undefined)
    .map((section: Record<string, any>) => [section.ref ?? section.name, section.$when]);
}

describe('section $when round-trip through the editor', () => {
  it('section and partial-ref $when survive toEditorState -> buildDescriptor', () => {
    const source = load('fast-curious');
    const back = roundTrip(source);

    expect(gates(back)).toEqual([
      ['flash-card', 'round_3=on'],
      ['video_3', 'round_3=on'],
      // The builder renames sections on export (outro -> color_7).
      ['color_7', 'end_card=on'],
      ['logo-bumper', 'logo_sting=on'],
    ]);
    expect(back.global.fields).toEqual(source.global?.fields);
  });

  it('keeps an array $when and leaves ungated sections clean', () => {
    const back = roundTrip({
      global: { orientation: 'landscape', musicEnabled: false },
      sections: [
        { name: 'a', type: 'color_background', options: { backgroundColor: '#000000', duration: 2 } },
        { name: 'b', type: 'color_background', $when: ['x=on', 'y=on'], options: { duration: 2 } },
      ],
    } as unknown as TemplateDescriptor);

    expect(back.sections[0]).not.toHaveProperty('$when');
    expect(back.sections[1].$when).toEqual(['x=on', 'y=on']);
  });

  it('keeps the gated logo sting and its portrait patch on present-yourself', () => {
    const source = load('present-yourself');
    const back = roundTrip(source);

    expect(gates(back)).toEqual([['logo-bumper', 'logo_sting=on']]);
    expect(Object.keys(back.formats.portrait.sections)).toHaveLength(
      Object.keys((source as any).formats.portrait.sections).length
    );
  });
});
