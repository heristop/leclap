import type { Template, Section, Project } from '@/src/types';
import type { TemplateField } from 'ffmpeg-video-composer/src/schemas/fields.schemas.ts';
import { declaredFields } from 'ffmpeg-video-composer/src/core/fields/declared.ts';
import {
  droppedClipSections,
  fieldMayStayEmpty,
  forcedOffToggles,
  optionalClipSections,
  resolveToggleAnswers,
} from '@leclap/creative-kit/editor';

// The section types a viewer actually fills in (everything else is authored into the template).
export const EDITABLE_TYPES = ['project_video', 'form', 'music', 'picture'] as const;

type KitDescriptor = Parameters<typeof optionalClipSections>[0];

// The gates live on the authored template: the catalog's expanded content has already settled every `$when`.
const gatedDescriptor = (template: Template): KitDescriptor =>
  (template.authored ?? template.content) as unknown as KitDescriptor;

/** Whether the clip (or picture) named `name` is recorded: an entry that holds something, not just a key. */
export const clipRecorded = (project: Project, name: string): boolean => Boolean(project.recordedVideos[name]);

const filmedClips = (project: Project): Set<string> =>
  new Set(Object.keys(project.recordedVideos).filter((name) => clipRecorded(project, name)));

const textAnswers = (formData: Project['formData']): Record<string, string> =>
  Object.fromEntries(
    Object.entries(formData).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  );

/** The answers the render takes: the toggle of an optional clip group with nothing filmed is forced off. */
export function renderAnswers(template: Template, project: Project): Project['formData'] {
  const resolved = resolveToggleAnswers(gatedDescriptor(template), textAnswers(project.formData), filmedClips(project));

  return { ...project.formData, ...resolved };
}

/** The toggles forced off because none of their optional clips is filmed, whatever the answer says. */
export function forcedToggles(template: Template, project: Project): Set<string> {
  return forcedOffToggles(gatedDescriptor(template), filmedClips(project));
}

/** A clip gated on a single on/off toggle: the viewer may leave it out. */
export function clipOptional(template: Template, name: string): boolean {
  return optionalClipSections(gatedDescriptor(template)).has(name);
}

/** An optional clip the render leaves out: its toggle is off, as answered or because none of its clips is filmed. */
export function clipLeftOut(template: Template, name: string, project: Project): boolean {
  return droppedClipSections(gatedDescriptor(template), textAnswers(renderAnswers(template, project))).has(name);
}

const fieldContracts = (template: Template | undefined): Map<string, TemplateField> => {
  return new Map(declaredFields((template?.authored ?? template?.content)?.global).map((field) => [field.name, field]));
};

const formCompleted = (section: Section, project: Project, template: Template | undefined): boolean => {
  const contracts = fieldContracts(template);

  return (section.options?.fields ?? []).every(
    (f) => Boolean(project.formData[f.name]) || fieldMayStayEmpty(contracts.get(f.name))
  );
};

// A section counts as done when its input exists: a recorded clip/picture (or an optional clip the render leaves
// out), every form field answered (or allowed to stay empty by its declared contract), or a music choice stored.
// Pure — no React — so the gating logic is unit-tested in isolation.
export function isSectionCompleted(section: Section, project: Project, template?: Template): boolean {
  if (section.type === 'project_video' || section.type === 'picture') {
    if (filmedClips(project).has(section.name)) return true;

    return template !== undefined && clipLeftOut(template, section.name, project);
  }

  if (section.type === 'form') return formCompleted(section, project, template);

  if (section.type === 'music') return Boolean(project.formData[`music_${section.name}`]);

  return false;
}

export function getSectionInfo(t: Template | undefined, p: Project | null): { filtered: Section[]; completed: number } {
  const filtered = (t?.content.sections ?? []).filter((s) => (EDITABLE_TYPES as readonly string[]).includes(s.type));

  return { filtered, completed: p ? filtered.filter((s) => isSectionCompleted(s, p, t)).length : 0 };
}
