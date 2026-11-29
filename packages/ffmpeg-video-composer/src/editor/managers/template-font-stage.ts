// The template's own faces (`global.fonts`) in the segment build: loaded once per template, handed to the
// segment so drawn text can select them (core/template-font-pick.ts), and written from their bytes under the
// bare name drawn text names them by, whatever else that name matches.

import type AbstractFilesystem from '../../platform/filesystem/AbstractFilesystem';
import type Template from '../../core/models/Template';
import type Segment from '../../core/models/Segment';
import type { TemplateFontFace } from '@/core/html/template-fonts';
import { stagedFace } from '@/core/template-font-pick';
import { templateFonts } from '../html/html-input-stage';

export type TemplateFaces = readonly TemplateFontFace[];

/** Loads the template's faces and hands them to the segment; none without `global.fonts`. */
export async function loadTemplateFaces(
  template: Pick<Template, 'descriptor'>,
  filesystem: AbstractFilesystem,
  segment: Pick<Segment, 'templateFaces'>
): Promise<TemplateFaces> {
  const faces = await templateFonts({ global: template.descriptor.global, filesystem });

  segment.templateFaces = faces.map(stagedFace);

  return faces;
}

/** Writes the declared face staged as `file` to `targetPath`; false when the template declares no such face. */
export async function writeTemplateFace(
  filesystem: Pick<AbstractFilesystem, 'writeFile'>,
  faces: TemplateFaces,
  file: string,
  targetPath: string
): Promise<boolean> {
  const declared = faces.find((face) => face.file === file);

  if (!declared) return false;

  await filesystem.writeFile(targetPath, declared.data);

  return true;
}
