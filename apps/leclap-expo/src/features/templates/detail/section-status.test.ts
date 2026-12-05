import type { Template, Section, Project } from '@/src/types';
import {
  isSectionCompleted,
  getSectionInfo,
  EDITABLE_TYPES,
  clipLeftOut,
  clipOptional,
  forcedToggles,
} from '@/src/features/templates/detail/section-status';
import { buildCatalog } from '@/src/templates/catalog';

const project = (over: Partial<Project> = {}): Project =>
  ({ recordedVideos: {}, formData: {}, ...over }) as unknown as Project;

const section = (over: Partial<Section>): Section => ({ name: 's', type: 'form', ...over }) as unknown as Section;

describe('isSectionCompleted', () => {
  it('video/picture: done when a clip is recorded', () => {
    const s = section({ name: 'intro', type: 'project_video' });
    expect(isSectionCompleted(s, project())).toBe(false);
    expect(isSectionCompleted(s, project({ recordedVideos: { intro: { path: 'x' } } as never }))).toBe(true);
  });

  it('form: done only when every field is answered', () => {
    const s = section({ type: 'form', options: { fields: [{ name: 'a' }, { name: 'b' }] } as never });
    expect(isSectionCompleted(s, project({ formData: { a: 'x' } }))).toBe(false);
    expect(isSectionCompleted(s, project({ formData: { a: 'x', b: 'y' } }))).toBe(true);
  });

  it('music: done when a track is stored under music_<name>', () => {
    const s = section({ name: 'bg', type: 'music' });
    expect(isSectionCompleted(s, project())).toBe(false);
    expect(isSectionCompleted(s, project({ formData: { music_bg: 'track1' } }))).toBe(true);
  });
});

describe('getSectionInfo', () => {
  const template = {
    content: {
      sections: [
        { name: 'intro', type: 'project_video' },
        { name: 'note', type: 'text' }, // not editable → filtered out
        { name: 'bg', type: 'music' },
      ],
    },
  } as unknown as Template;

  it('keeps only editable section types', () => {
    const { filtered } = getSectionInfo(template, null);
    expect(filtered.map((s) => s.name)).toEqual(['intro', 'bg']);
    expect(EDITABLE_TYPES).toContain('project_video');
  });

  it('counts completed editable sections', () => {
    const p = project({ recordedVideos: { intro: { path: 'x' } } as never, formData: { music_bg: 't' } });
    expect(getSectionInfo(template, p).completed).toBe(2);
  });

  it('reports zero completed when project is null', () => {
    expect(getSectionInfo(template, null).completed).toBe(0);
  });
});

describe('optional parts', () => {
  const catalog = buildCatalog([]);
  const sample = (id: string): Template => catalog.find((t) => t.id === id)!;
  const sectionOf = (template: Template, name: string): Section =>
    template.content.sections!.find((s) => s.name === name)!;
  const filmed = (...names: string[]) =>
    Object.fromEntries(names.map((name) => [name, { path: `/${name}.mp4` }])) as never;

  it('an unfilmed optional clip counts as completed', () => {
    const fc = sample('fast-curious');

    expect(isSectionCompleted(sectionOf(fc, 'video_3'), project(), fc)).toBe(true);
    expect(clipLeftOut(fc, 'video_3', project())).toBe(true);
  });

  it('a required clip still blocks', () => {
    const fc = sample('fast-curious');

    expect(isSectionCompleted(sectionOf(fc, 'video_2'), project(), fc)).toBe(false);
  });

  it('an optional clip is kept, and filmed, once its toggle is on and it is filmed', () => {
    const fc = sample('fast-curious');
    const p = project({ recordedVideos: filmed('video_3') });

    expect(clipLeftOut(fc, 'video_3', p)).toBe(false);
    expect(clipOptional(fc, 'video_3')).toBe(true);
    expect(clipOptional(fc, 'video_2')).toBe(false);
  });

  it('a clip turned off is left out even when filmed', () => {
    const fc = sample('fast-curious');

    expect(
      clipLeftOut(fc, 'video_3', project({ recordedVideos: filmed('video_3'), formData: { round_3: 'off' } }))
    ).toBe(true);
  });

  it('forces a toggle off only when none of its optional clips is filmed', () => {
    const fc = sample('fast-curious');

    expect([...forcedToggles(fc, project())]).toEqual(['round_3']);
    expect([...forcedToggles(fc, project({ recordedVideos: filmed('video_3') }))]).toEqual([]);
  });

  it('an unfilmed sibling of a filmed optional clip still blocks', () => {
    const template = {
      content: { sections: [] },
      authored: {
        global: { fields: { extra: { type: 'enum', options: ['on', 'off'], default: 'on' } } },
        sections: [
          { name: 'a', type: 'project_video', $when: 'extra=on' },
          { name: 'b', type: 'project_video', $when: 'extra=on' },
        ],
      },
    } as unknown as Template;
    const b = section({ name: 'b', type: 'project_video' });

    expect(isSectionCompleted(b, project({ recordedVideos: filmed('a') }), template)).toBe(false);
    expect(isSectionCompleted(b, project(), template)).toBe(true);
  });

  it('reads a blank toggle answer as its default', () => {
    const fc = sample('fast-curious');

    expect(clipLeftOut(fc, 'video_3', project({ recordedVideos: filmed('video_3'), formData: { round_3: '' } }))).toBe(
      false
    );
  });

  it('an optional declared field may stay empty', () => {
    const sp = sample('square-promo');
    const form = sectionOf(sp, 'form_1');

    expect(isSectionCompleted(form, project({ formData: { form_1_headline: 'Hi', form_1_subtitle: '' } }), sp)).toBe(
      true
    );
  });

  it('a required form field still blocks', () => {
    const sp = sample('square-promo');
    const form = sectionOf(sp, 'form_1');

    expect(isSectionCompleted(form, project({ formData: { form_1_headline: '', form_1_subtitle: 'x' } }), sp)).toBe(
      false
    );
  });

  it('getSectionInfo counts a left-out clip as completed', () => {
    const fc = sample('fast-curious');
    const p = project({ recordedVideos: filmed('video_1', 'video_2'), formData: { form_1_firstname: 'Ada' } });

    expect(getSectionInfo(fc, p).completed).toBe(getSectionInfo(fc, p).filtered.length);
  });
});
