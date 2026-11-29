// A tuned look ({ preset, strength, options }) must survive opening a template in the builder and saving
// it, and the retro look options panel is read off the engine schema.
import { describe, it, expect } from 'vitest';
import {
  buildDescriptor,
  isTunableLook,
  lookDescriptor,
  retroLookFields,
  toEditorState,
  withLookOption,
  type TemplateDescriptor,
} from '../src/editor/templateEditorModel';
import { TemplateDescriptorSchema } from 'ffmpeg-video-composer/src/schemas/template.schemas.ts';

function roundTrip(descriptor: TemplateDescriptor) {
  return buildDescriptor(toEditorState({ id: 't', name: 'T', description: '', orientation: 'landscape', descriptor }));
}

const section = (look: unknown) => ({
  name: 'hook',
  type: 'color_background',
  options: { backgroundColor: '#000000', duration: 3 },
  look,
});

describe('tuned looks round-trip through the editor', () => {
  it('keeps a section retro look with its strength and options', () => {
    const look = { preset: 'vhs', strength: 0.7, options: { tracking: 'off', bleed: 2.5 } };
    const back = roundTrip({
      global: { orientation: 'landscape' },
      sections: [section(look)],
    } as unknown as TemplateDescriptor);

    expect(back.sections?.[0]).toMatchObject({ look });
    expect(TemplateDescriptorSchema.safeParse(back).success).toBe(true);
  });

  it('keeps a global tuned look and a LUT look strength', () => {
    const descriptor = {
      global: { orientation: 'landscape', look: { preset: 'old-film', options: { tone: 'cyan' } } },
      sections: [section({ preset: 'teal-orange', strength: 0.4 })],
    } as unknown as TemplateDescriptor;
    const back = roundTrip(descriptor);

    expect(back.global?.look).toEqual({ preset: 'old-film', options: { tone: 'cyan' } });
    expect(back.sections?.[0]).toMatchObject({ look: { preset: 'teal-orange', strength: 0.4 } });
  });

  it('keeps a bare preset a string', () => {
    const back = roundTrip({
      global: { orientation: 'landscape', look: 'vhs' },
      sections: [section('super-8')],
    } as unknown as TemplateDescriptor);

    expect(back.global?.look).toBe('vhs');
    expect(back.sections?.[0]).toMatchObject({ look: 'super-8' });
  });
});

describe('look tune helpers', () => {
  it('writes the string form when nothing is tuned, and the object form otherwise', () => {
    expect(lookDescriptor('vhs', undefined)).toBe('vhs');
    expect(lookDescriptor('vhs', {})).toBe('vhs');
    expect(lookDescriptor('vhs', { options: { bleed: 2 } })).toEqual({ preset: 'vhs', options: { bleed: 2 } });
    expect(lookDescriptor(undefined, { strength: 0.5 })).toBeUndefined();
  });

  it('sets and clears one option, pruning an empty tune', () => {
    const tune = withLookOption(undefined, 'grain', 2);
    expect(tune).toEqual({ options: { grain: 2 } });
    expect(withLookOption(tune, 'grain', undefined)).toBeUndefined();
    expect(withLookOption({ strength: 0.5 }, 'strength', undefined)).toBeUndefined();
    expect(withLookOption(tune, 'strength', 0.6)).toEqual({ strength: 0.6, options: { grain: 2 } });
  });

  it('derives the option controls from the engine schema', () => {
    expect(isTunableLook('super-8')).toBe(true);
    expect(isTunableLook('cinematic')).toBe(false);
    expect(retroLookFields('cinematic')).toEqual([]);
    expect(retroLookFields('super-8').map((f) => f.key)).toEqual([
      'grain',
      'weave',
      'flicker',
      'warmth',
      'fps',
      'halation',
    ]);
    expect(retroLookFields('super-8').find((f) => f.key === 'fps')).toEqual({
      key: 'fps',
      kind: 'enum',
      options: ['16', '18', '24'],
    });
    expect(retroLookFields('vhs-tracking').find((f) => f.key === 'headSwitch')).toEqual({
      key: 'headSwitch',
      kind: 'boolean',
    });
    expect(retroLookFields('old-film').find((f) => f.key === 'tone')).toEqual({
      key: 'tone',
      kind: 'enum',
      options: ['sepia', 'mono', 'cyan'],
    });
    expect(retroLookFields('vhs').find((f) => f.key === 'bleed')).toMatchObject({ kind: 'number', min: 0, max: 3 });
  });
});
