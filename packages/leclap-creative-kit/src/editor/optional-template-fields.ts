import type { EditableTemplate, EditorState } from './model';
import { editorFormatsFrom } from './formats-passthrough';
import { editorMotionFrom } from './motion-passthrough';
import { watermarkFrom } from './to-editor-overlay';
import { baseOrientationOf, frameFieldsFrom } from './frame-format';
import { lookTuneFrom } from './look-tune';

export function optionalTemplateFields(template: EditableTemplate): Partial<EditorState> {
  const motion = editorMotionFrom(template.descriptor.global);
  const formats = editorFormatsFrom(template.descriptor);
  const watermark = watermarkFrom(template.descriptor.global);
  const global = template.descriptor.global;

  return {
    // The frame's base geometry: a feed template opens as portrait whatever orientation the caller derived.
    orientation: baseOrientationOf(template),
    ...frameFieldsFrom(global),
    ...(motion ? { motion } : {}),
    ...(formats ? { formats } : {}),
    ...(watermark ? { watermark } : {}),
    ...(global?.look ? { globalLook: typeof global.look === 'string' ? global.look : global.look.preset } : {}),
    ...(lookTuneFrom(global?.look) ? { globalLookTune: lookTuneFrom(global?.look) } : {}),
  };
}
