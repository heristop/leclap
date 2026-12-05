// Declared fields no form section asks for still need a value: the builder lists them as a "template
// inputs" scene, counted in the progress and pointed at by the next cue, instead of reporting every scene
// done and letting the render fail on the missing value.
import { describe, expect, it } from 'vitest';
import { templateService, type InputSection, type Template } from '@/services/templateService';
import { APP_TEMPLATES_BY_ID } from '@leclap/creative-kit';
import { TEMPLATE_INPUTS_SECTION } from '@/services/template-inputs';
import { hubProgress, nextCue, sectionComplete, type SceneModel } from './sceneStatus';

const template = {
  id: 't',
  descriptor: {
    global: {
      fields: {
        TITLE: { type: 'text', required: true },
        HOLD: { type: 'number', default: 3 },
        CITY: { type: 'text', required: true },
      },
    },
    sections: [
      { name: 'f', type: 'form', options: { fields: [{ name: 'CITY', maxLength: 20, label: { en: 'City' } }] } },
      {
        name: 'card',
        type: 'color_background',
        options: { backgroundColor: '#000000', duration: '{{ HOLD }}' },
        filters: [{ type: 'drawtext', values: { text: { en: '{{ TITLE }} {{ CITY }}' } } }],
      },
    ],
  },
} as unknown as Template;

function model(formData: Record<string, string>): SceneModel {
  return {
    clipsBySection: {},
    rushesBySection: {},
    editsBySection: {},
    formData,
    musicChoice: null,
    backgroundChoice: null,
  };
}

describe('declared fields bound to no form section', () => {
  const sections = templateService.orderedInputSections(template.descriptor);
  const inputs = sections.find((section) => section.name === TEMPLATE_INPUTS_SECTION);

  it('get their own scene, asking only for them', () => {
    expect(inputs?.kind).toBe('form');
    expect(
      templateService.extractFormFieldsForSection(template.descriptor, TEMPLATE_INPUTS_SECTION).map((f) => f.name)
    ).toEqual(['TITLE', 'HOLD']);
  });

  it('keep the progress and the next cue open until the required one is filled', () => {
    const filledForm = model({ CITY: 'Lyon' });

    expect(hubProgress(sections, template, filledForm, false).remaining).toBe(1);
    expect(sections[nextCue(sections, template, filledForm, false).nextSectionIndex]?.name).toBe(
      TEMPLATE_INPUTS_SECTION
    );
    expect(inputs && sectionComplete(template, inputs, filledForm)).toBe(false);

    const done = model({ CITY: 'Lyon', TITLE: 'Launch' });

    expect(hubProgress(sections, template, done, false).remaining).toBe(0);
    expect(nextCue(sections, template, done, false).nextSectionIndex).toBe(-1);
  });

  it('adds no scene when every declared field has a form', () => {
    const bound = {
      ...template.descriptor,
      global: { fields: { CITY: { type: 'text', required: true } } },
    } as unknown as Template['descriptor'];

    expect(templateService.orderedInputSections(bound).map((section) => section.name)).toEqual(['f']);
  });
});

describe('optional clips', () => {
  const fastCurious = {
    id: 'fast-curious',
    descriptor: APP_TEMPLATES_BY_ID['fast-curious']?.descriptor,
  } as unknown as Template;
  const clip = (name: string): InputSection => ({ name, kind: 'clip', clipIndex: 0, title: { en: name } });

  it('an unfilmed optional clip is complete; an unfilmed required clip is not', () => {
    expect(sectionComplete(fastCurious, clip('video_3'), model({}))).toBe(true);
    expect(sectionComplete(fastCurious, clip('video_1'), model({}))).toBe(false);
  });

  it('a filmed required clip is complete', () => {
    const filmed = { ...model({}), clipsBySection: { video_1: new File([], 'a.mp4') } };

    expect(sectionComplete(fastCurious, clip('video_1'), filmed)).toBe(true);
  });

  it('an unfilmed optional clip whose toggle sibling is filmed is incomplete', () => {
    const pair = {
      id: 'pair',
      descriptor: {
        global: { fields: { bonus: { type: 'enum', options: ['on', 'off'], default: 'on' } } },
        sections: [
          { name: 'video_1', type: 'project_video', options: {} },
          { name: 'bonus_a', type: 'project_video', options: {}, $when: 'bonus=on' },
          { name: 'bonus_b', type: 'project_video', options: {}, $when: 'bonus=on' },
        ],
      },
    } as unknown as Template;
    const onlyA = { ...model({}), clipsBySection: { bonus_a: new File([], 'a.mp4') } };

    expect(sectionComplete(pair, clip('bonus_a'), onlyA)).toBe(true);
    expect(sectionComplete(pair, clip('bonus_b'), onlyA)).toBe(false);
    expect(sectionComplete(pair, clip('bonus_b'), model({}))).toBe(true);
  });
});
