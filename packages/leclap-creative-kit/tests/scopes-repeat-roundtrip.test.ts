// The builder has no controls for a ref's variant, a repeat, global.scopes or global.poster yet; opening a template
// in the builder and saving it must keep them, as it keeps the other motion fields (motion-passthrough.ts).
import { describe, it, expect } from 'vitest';
import { buildDescriptor, toEditorState, type TemplateDescriptor } from '../src/editor/templateEditorModel';

type Bag = Record<string, any>;

function roundTrip(descriptor: Bag): Bag {
  const template = { id: 't', name: 'T', description: '', orientation: 'portrait' as const };

  return buildDescriptor(toEditorState({ ...template, descriptor: descriptor as TemplateDescriptor })) as Bag;
}

const scopes = { evidence: { defaults: { accent: '#7C83FD' } } };
const poster = { at: 2, footer: { html: '<p>Ticket</p>' } };

describe('variant, repeat, global.scopes and global.poster round-trip through the editor', () => {
  it('keeps a ref variant and repeat', () => {
    const back = roundTrip({
      global: { orientation: 'portrait' },
      sections: [{ type: 'partial', ref: 'evidence-cards', variant: 'portrait', repeat: { over: 'cards' } }],
    });

    expect(back.sections[0]).toMatchObject({ ref: 'evidence-cards', variant: 'portrait', repeat: { over: 'cards' } });
  });

  it('keeps the repeat of a section the template wrote itself', () => {
    const back = roundTrip({
      global: { orientation: 'portrait' },
      sections: [
        {
          name: 'row',
          type: 'color_background',
          repeat: { over: 'rows', as: 'row' },
          options: { backgroundColor: '#000000', duration: 1 },
        },
      ],
    });

    expect(back.sections[0].repeat).toEqual({ over: 'rows', as: 'row' });
  });

  it('keeps global.scopes and global.poster', () => {
    const back = roundTrip({ global: { orientation: 'portrait', scopes, poster }, sections: [] });

    expect(back.global.scopes).toEqual(scopes);
    expect(back.global.poster).toEqual(poster);
  });

  it('adds none of them to a template without them', () => {
    const back = roundTrip({
      global: { orientation: 'portrait' },
      sections: [{ type: 'partial', ref: 'flash-card' }],
    });

    expect(back.global).not.toHaveProperty('scopes');
    expect(back.global).not.toHaveProperty('poster');
    expect(back.sections[0]).not.toHaveProperty('variant');
    expect(back.sections[0]).not.toHaveProperty('repeat');
  });
});
