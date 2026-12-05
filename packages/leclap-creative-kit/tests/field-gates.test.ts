import { describe, expect, it } from 'vitest';
import type { TemplateDescriptor } from 'ffmpeg-video-composer/src/core/types.d.ts';
import fastCuriousJson from '../src/templates/fast-curious.json';
import squarePromoJson from '../src/templates/square-promo.json';
import presentYourselfJson from '../src/templates/present-yourself.json';
import {
  droppedClipSections,
  fieldGates,
  fieldMayStayEmpty,
  forcedOffToggles,
  isToggleField,
  optionalClipSections,
  resolveToggleAnswers,
  toggleGates,
} from '../src/editor';

const fastCurious = fastCuriousJson as unknown as TemplateDescriptor;
const squarePromo = squarePromoJson as unknown as TemplateDescriptor;
const presentYourself = presentYourselfJson as unknown as TemplateDescriptor;
const filmed = (...names: string[]) => new Set(names);

describe('field gates', () => {
  it('lists the toggles of fast-curious with what they gate, in declaration order', () => {
    expect(toggleGates(fastCurious).map((g) => [g.field.name, g.targets.length])).toEqual([
      ['round_3', 2],
      ['end_card', 1],
      ['logo_sting', 1],
    ]);
  });

  it('describes a gated section by index, type, name and ref', () => {
    const [round3] = toggleGates(fastCurious);

    expect(round3.targets).toEqual([
      { kind: 'section', index: 6, type: 'partial', ref: 'flash-card' },
      { kind: 'section', index: 7, type: 'project_video', name: 'video_3' },
    ]);
  });

  it('gates present-yourself on its logo sting', () => {
    expect(toggleGates(presentYourself).map((g) => [g.field.name, g.targets.length])).toEqual([['logo_sting', 1]]);
  });

  it('reports a gated element with its list and index', () => {
    const gates = fieldGates(squarePromo);

    expect(gates.map((g) => g.field.name)).toEqual(['end_card', 'form_1_subtitle']);
    expect(gates[1].targets).toEqual([{ kind: 'element', section: 1, list: 'filters', index: 2 }]);
    expect(toggleGates(squarePromo).map((g) => g.field.name)).toEqual(['end_card']);
  });

  it('ignores gate names that are not declared fields', () => {
    const descriptor = {
      global: { fields: { a: { type: 'text' } } },
      sections: [{ type: 'color_background', $when: 'nope' }],
    } as unknown as TemplateDescriptor;

    expect(fieldGates(descriptor)).toEqual([]);
  });

  it('describes a gated global animation as its own target, with its id when it has one', () => {
    const descriptor = {
      global: {
        fields: { glow: { type: 'enum', options: ['on', 'off'], default: 'on' } },
        animations: [{ id: 'a1', $when: 'glow=on' }, { $when: 'glow=on' }],
      },
      sections: [],
    } as unknown as TemplateDescriptor;

    expect(toggleGates(descriptor)[0].targets).toEqual([
      { kind: 'global-animation', index: 0, id: 'a1' },
      { kind: 'global-animation', index: 1 },
    ]);
  });

  it('does not read sections nested inside an inline partial', () => {
    const descriptor = {
      global: { fields: { x: { type: 'text' } } },
      sections: [{ type: 'partial', sections: [{ type: 'color_background', filters: [{ $when: 'x' }] }] }],
    } as unknown as TemplateDescriptor;

    expect(fieldGates(descriptor)).toEqual([]);
  });

  it('is not a toggle when the enum has other options', () => {
    expect(isToggleField({ name: 'x', type: 'enum', options: ['a', 'b'], default: 'a' })).toBe(false);
    expect(isToggleField({ name: 'x', type: 'enum', options: ['off', 'on'], default: 'on' })).toBe(true);
    expect(isToggleField({ name: 'x', type: 'enum', options: ['on', 'off'], default: 'off' })).toBe(true);
    expect(isToggleField({ name: 'x', type: 'enum', options: ['on', 'off', 'on'], default: 'on' })).toBe(false);
    expect(isToggleField({ name: 'x', type: 'text' })).toBe(false);
  });

  it('is not a toggle without an on or off default: the engine reads no answer there as a failed `x=on`', () => {
    expect(isToggleField({ name: 'x', type: 'enum', options: ['on', 'off'] })).toBe(false);
    expect(isToggleField({ name: 'x', type: 'enum', options: ['on', 'off'], default: 'maybe' })).toBe(false);
  });
});

describe('optional clips', () => {
  it('maps video_3 to round_3 as an optional clip', () => {
    expect(optionalClipSections(fastCurious)).toEqual(new Map([['video_3', 'round_3']]));
  });

  it('forces round_3 off when video_3 is not filmed, and keeps an explicit answer otherwise', () => {
    expect(resolveToggleAnswers(fastCurious, {}, filmed('video_1', 'video_2'))).toEqual({ round_3: 'off' });
    expect(resolveToggleAnswers(fastCurious, { end_card: 'off' }, filmed('video_1', 'video_2', 'video_3'))).toEqual({
      end_card: 'off',
    });
  });

  it('drops video_3 only when round_3 is off', () => {
    expect(droppedClipSections(fastCurious, { round_3: 'off' })).toEqual(new Set(['video_3']));
    expect(droppedClipSections(fastCurious, { round_3: 'on' })).toEqual(new Set());
    expect(droppedClipSections(fastCurious, {})).toEqual(new Set());
  });
});

// Two clips on one toggle: filmed footage is never silently discarded.
const pairedClips = {
  global: { fields: { extras: { type: 'enum', options: ['on', 'off'], default: 'on' } } },
  sections: [
    { name: 'main', type: 'project_video' },
    { name: 'extra_a', type: 'project_video', $when: 'extras=on' },
    { name: 'extra_b', type: 'project_video', $when: 'extras=on' },
  ],
} as unknown as TemplateDescriptor;

describe('optional clips sharing a toggle', () => {
  it('forces the toggle off only when none of its clips is filmed', () => {
    expect(resolveToggleAnswers(pairedClips, {}, filmed('main'))).toEqual({ extras: 'off' });
    expect(resolveToggleAnswers(pairedClips, {}, filmed('main', 'extra_a'))).toEqual({});
    expect(resolveToggleAnswers(pairedClips, { extras: 'on' }, filmed('main', 'extra_b'))).toEqual({ extras: 'on' });
  });

  it('keeps the unfilmed sibling of a filmed clip, so it still needs footage', () => {
    const answers = resolveToggleAnswers(pairedClips, {}, filmed('main', 'extra_a'));

    expect(droppedClipSections(pairedClips, answers)).toEqual(new Set());
  });

  it('names the toggles it forces off', () => {
    expect(forcedOffToggles(fastCurious, filmed('video_1', 'video_2'))).toEqual(new Set(['round_3']));
    expect(forcedOffToggles(fastCurious, filmed('video_1', 'video_2', 'video_3'))).toEqual(new Set());
    expect(forcedOffToggles(pairedClips, filmed('extra_b'))).toEqual(new Set());
  });
});

describe('blank toggle answers', () => {
  it('reads a blank answer as the default, like the engine', () => {
    expect(droppedClipSections(fastCurious, { round_3: '' })).toEqual(new Set());
    expect(droppedClipSections(fastCurious, { round_3: '  ' })).toEqual(new Set());

    const offByDefault = {
      ...pairedClips,
      global: { fields: { extras: { type: 'enum', options: ['on', 'off'], default: 'off' } } },
    } as unknown as TemplateDescriptor;

    expect(droppedClipSections(offByDefault, { extras: '' })).toEqual(new Set(['extra_a', 'extra_b']));
  });

  it('forces a blank answer off when the clip is not filmed', () => {
    expect(resolveToggleAnswers(fastCurious, { round_3: '' }, filmed('video_1', 'video_2'))).toEqual({
      round_3: 'off',
    });
  });
});

describe('fieldMayStayEmpty', () => {
  it('accepts a default or an optional text field and refuses a required one', () => {
    expect(fieldMayStayEmpty({ name: 'a', type: 'number', default: 1 })).toBe(true);
    expect(fieldMayStayEmpty({ name: 'a', type: 'text', required: false })).toBe(true);
    expect(fieldMayStayEmpty({ name: 'a', type: 'text', required: true })).toBe(false);
    expect(fieldMayStayEmpty(undefined)).toBe(false);
  });
});
