import type { Template, Section, Project } from '@/src/types';
import { computeAllDone, computeProgress } from '@/src/features/templates/detail/progress';
import { getSectionInfo } from '@/src/features/templates/detail/section-status';
import { buildCatalog } from '@/src/templates/catalog';

const template = { content: { sections: [] } } as unknown as Template;
const project = (over: Partial<Project> = {}): Project =>
  ({ recordedVideos: {}, formData: {}, ...over }) as unknown as Project;
const videoSection = (name: string): Section => ({ name, type: 'project_video' }) as unknown as Section;

describe('computeAllDone', () => {
  it('is false while loading (no project or template)', () => {
    expect(computeAllDone(null, template, [], false, false)).toBe(false);
    expect(computeAllDone(project(), undefined, [], false, false)).toBe(false);
  });

  it('is vacuously true for a template with no editable sections and no media step', () => {
    expect(computeAllDone(project(), template, [], false, false)).toBe(true);
  });

  it('requires every editable section complete', () => {
    const sections = [videoSection('a'), videoSection('b')];
    expect(
      computeAllDone(project({ recordedVideos: { a: { path: 'x' } } as never }), template, sections, false, false)
    ).toBe(false);
    expect(
      computeAllDone(
        project({ recordedVideos: { a: { path: 'x' }, b: { path: 'y' } } as never }),
        template,
        sections,
        false,
        false
      )
    ).toBe(true);
  });

  it('gates on the media step when present', () => {
    expect(computeAllDone(project(), template, [], true, false)).toBe(false);
    expect(computeAllDone(project(), template, [], true, true)).toBe(true);
  });
});

describe('computeAllDone with optional parts', () => {
  const fc = buildCatalog([]).find((t) => t.id === 'fast-curious')!;
  const filmed = (...names: string[]) =>
    Object.fromEntries(names.map((name) => [name, { path: `/${name}.mp4` }])) as never;

  it('is true with video_3 unfilmed on fast-curious', () => {
    const p = project({ recordedVideos: filmed('video_1', 'video_2'), formData: { form_1_firstname: 'Ada' } });
    const { filtered } = getSectionInfo(fc, p);

    expect(filtered.map((s) => s.name)).toContain('video_3');
    expect(computeAllDone(p, fc, filtered, false, false)).toBe(true);
  });

  it('is false while a required clip is unfilmed', () => {
    const p = project({ recordedVideos: filmed('video_1'), formData: { form_1_firstname: 'Ada' } });

    expect(computeAllDone(p, fc, getSectionInfo(fc, p).filtered, false, false)).toBe(false);
  });
});

describe('computeProgress', () => {
  it('counts sections only when there is no media step', () => {
    expect(computeProgress([videoSection('a'), videoSection('b')], 1, false, false)).toEqual({
      totalItems: 2,
      totalDone: 1,
    });
  });

  it('adds the media step to totals and to done when complete', () => {
    expect(computeProgress([videoSection('a')], 1, true, false)).toEqual({ totalItems: 2, totalDone: 1 });
    expect(computeProgress([videoSection('a')], 1, true, true)).toEqual({ totalItems: 2, totalDone: 2 });
  });
});
