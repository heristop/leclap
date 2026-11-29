import { describe, expect, it } from 'vitest';
import type { TemplatePartial } from '@leclap/creative-kit/partials';
import { newSection } from '../templateEditorModel';
import { draftStateFromPartial, partialFromDraftState } from './partialDraft';

const partial: TemplatePartial = {
  id: 'local:intro',
  description: 'Intro fragment',
  sections: [
    { name: 'intro', type: 'color_background', options: { duration: 2, backgroundColor: '#111111' } },
    {
      name: 'name',
      type: 'form',
      options: { fields: [{ name: 'first_name', label: { en: 'First name' }, maxLength: 32 }] },
    },
  ],
};

describe('partialDraft', () => {
  it('hydrates a partial into an editor draft state', () => {
    const state = draftStateFromPartial(partial);

    expect(state.id).toBe('local:intro');
    expect(state.name).toBe('local:intro');
    expect(state.description).toBe('Intro fragment');
    expect(state.sections.map((section) => section.kind)).toEqual(['color', 'form']);
  });

  it('carries the partial variable defaults through an edit', () => {
    const withDefaults: TemplatePartial = { ...partial, variables: { optionA: 'THIS', colorA: '#ff2e4d' } };
    const state = draftStateFromPartial(withDefaults);

    expect(state.globalVariables).toEqual([
      { name: 'optionA', value: 'THIS' },
      { name: 'colorA', value: '#ff2e4d' },
    ]);
    expect(partialFromDraftState(state).variables).toEqual({ optionA: 'THIS', colorA: '#ff2e4d' });
  });

  it('keeps typed defaults out of the draft variables, which only hold text', () => {
    const typed: TemplatePartial = {
      ...partial,
      variables: { colorA: '#ff2e4d', hold: { at: 1, for: 2 }, seconds: 6, focus: null },
    };

    expect(draftStateFromPartial(typed).globalVariables).toEqual([{ name: 'colorA', value: '#ff2e4d' }]);
  });

  it('serializes an editor draft back to a partial descriptor fragment', () => {
    const state = draftStateFromPartial(partial);
    const saved = partialFromDraftState({ ...state, sections: [newSection('color')] });

    expect(saved).toEqual({
      id: 'local:intro',
      description: 'Intro fragment',
      sections: [{ name: 'color_1', type: 'color_background', options: { duration: 3, backgroundColor: '#7C83FD' } }],
    });
  });

  it('writes back the typed defaults, the escaping and the variants a draft has no control for', () => {
    const rich: TemplatePartial = {
      ...partial,
      variables: { colorA: '#ff2e4d', hold: { at: 1, for: 2 }, seconds: 6, focus: null },
      escape: true,
      variants: { portrait: { seconds: 8 } },
      envelope: { in: 0.5, out: 0.5 },
      syncPoints: [{ id: 'hit', offset: 0.4 }],
      jobs: ['prove'],
    };
    const state = draftStateFromPartial(rich);
    const saved = partialFromDraftState({ ...state, globalVariables: [{ name: 'colorA', value: '#000000' }] });

    expect(saved).toMatchObject({
      variables: { colorA: '#000000', hold: { at: 1, for: 2 }, seconds: 6, focus: null },
      escape: true,
      variants: { portrait: { seconds: 8 } },
      envelope: { in: 0.5, out: 0.5 },
      syncPoints: [{ id: 'hit', offset: 0.4 }],
      jobs: ['prove'],
    });
  });

  it('keeps them through a duplicate, which serializes the draft under a fresh id', () => {
    const rich: TemplatePartial = { ...partial, variables: { seconds: 6 }, escape: true };
    const duplicated = partialFromDraftState({ ...draftStateFromPartial(rich), id: 'local:intro-2' });

    expect(duplicated).toMatchObject({ id: 'local:intro-2', variables: { seconds: 6 }, escape: true });
  });
});
