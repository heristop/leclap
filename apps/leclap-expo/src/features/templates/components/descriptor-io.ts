// The pure halves of the builder's import and draft preview, kept free of React Native imports so they run
// under jest. Import: a descriptor's own frame wins (feed opens as portrait geometry in a feed frame), and an
// export resolution the device refuses (4k) is clamped to 1080p, reported so the screen can say so. Draft: the
// format is kept and the export resolution is not, so the preview stays quick (as on web).
import { TemplateDescriptorSchema } from 'ffmpeg-video-composer/src/schemas/template.schemas.ts';
import type { TemplateDescriptor } from '@/src/types';
import { EXPORT_RESOLUTIONS } from '../orientationMeta';
import { buildDescriptor, toEditorState, type EditableTemplate, type EditorState } from '../model/templateEditorModel';

export interface ImportedTemplate {
  state: EditorState;
  /** The file asked for a resolution the device refuses; it was lowered to 1080p. */
  resolutionClamped: boolean;
}

export function importedEditorState(
  raw: string,
  current: EditorState,
  offered: readonly string[] = EXPORT_RESOLUTIONS
): ImportedTemplate {
  const parsed = TemplateDescriptorSchema.safeParse(JSON.parse(raw));

  if (!parsed.success) throw new Error('Not a valid template descriptor');

  // The Zod-inferred shape and the core descriptor type are structurally identical here; cast so the
  // import reads meta/global (present on the core type) and feeds toEditorState's EditableTemplate.
  const descriptor = parsed.data as unknown as EditableTemplate['descriptor'];
  const state = toEditorState({
    id: current.id,
    name: descriptor.meta?.name ?? current.name,
    description: descriptor.meta?.description ?? current.description,
    orientation: 'landscape',
    descriptor,
  });
  const requested = state.resolution;

  if (requested === undefined || offered.includes(requested)) {
    return { state, resolutionClamped: false };
  }

  return { state: { ...state, resolution: '1080p' }, resolutionClamped: true };
}

/** The descriptor a draft preview compiles: the built one without the export resolution. */
export function draftDescriptor(state: EditorState): TemplateDescriptor {
  const descriptor = buildDescriptor(state);

  delete descriptor.global?.resolution;

  return descriptor as unknown as TemplateDescriptor;
}
