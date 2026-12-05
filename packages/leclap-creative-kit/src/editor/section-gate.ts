// A section's `$when` gate rides through the editor as `when`: there is no control for it yet, so a folded
// template keeps its toggles on save. Element-level `$when` (the subtitle drawtext) is not carried: drawtext
// filters are re-parsed into overlays, so after an edit the subtitle is drawn ungated.
import type { TemplateDescriptor, Section, PartialSection } from 'ffmpeg-video-composer/src/core/types.d.ts';
import type { EditorSection } from './model';

type StoredDescriptorSection = NonNullable<TemplateDescriptor['sections']>[number];

export function isPartialSection(s: StoredDescriptorSection): s is PartialSection {
  return s.type === 'partial';
}

export function isRenderableSection(s: StoredDescriptorSection): s is Section {
  return s.type !== 'partial' && typeof s.name === 'string';
}

type Gate = string | string[];

/** The editor section with the stored section's `$when` read into `when`. */
export function withStoredGate(section: EditorSection, stored: object): EditorSection {
  const when = (stored as { $when?: Gate }).$when;

  return when === undefined ? section : { ...section, when };
}

/** The descriptor section with the editor section's `when` written back as `$when`. */
export function withEmittedGate<T extends object>(built: T, section: EditorSection): T {
  return section.when === undefined ? built : Object.assign({}, built, { $when: section.when });
}
