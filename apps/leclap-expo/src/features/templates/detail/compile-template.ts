import type { Template, Project } from '@/src/types';
import { fieldInputValues } from '@leclap/creative-kit/editor';
import { declaredFields } from 'ffmpeg-video-composer/src/core/fields/declared.ts';
import { expandCatalogPartials } from '@/src/templates/catalog';

// What a placeholder reads for each answer: a blank one means the declared field's default (the engine's
// givenOrDefault), not an empty text; an answer with no default to fall back on is written as given.
function answerTexts(formData: Project['formData'], global: unknown): [string, string][] {
  const defaults = new Map(
    declaredFields(global).flatMap((field) => (field.default === undefined ? [] : [[field.name, field.default]]))
  );

  return Object.entries(formData).map(([key, value]): [string, string] => {
    const text = String(value);
    const fallback = text.trim() === '' ? defaults.get(key) : undefined;

    if (fallback === undefined) return [key, text];

    return [key, typeof fallback === 'string' ? fallback : JSON.stringify(fallback)];
  });
}

// Substitute every `{{ key }}` placeholder in the template JSON with the viewer's answer. The
// substitution runs over the serialized template. The key is regex-escaped so a field name with
// special characters can't inject a pattern. The value is JSON-escaped (minus its wrapping quotes)
// so quotes/newlines/backslashes in an answer stay valid JSON, and it's spliced via a replacement
// function so `$`-sequences in the answer land literally instead of acting as replacement patterns.
// With the `authored` template (partial refs unexpanded), its partials expand again with the answers first: a
// partial that escapes its values reads them before it expands, as the engine's own render does. A template that
// cannot expand throws its refusal (code, message) for the compile to report; nothing is substituted for it.
export function compileTemplate(
  content: Template['content'],
  formData: Project['formData'],
  authored?: Template['authored']
): Record<string, unknown> {
  let str = JSON.stringify(
    authored ? expandCatalogPartials(authored, fieldInputValues(authored.global, formData)) : content
  );

  for (const [key, value] of answerTexts(formData, (authored ?? content).global)) {
    const pattern = new RegExp(`{{ ${key} }}`.replace(/[-\\^$*+?.()|[\]{}]/g, String.raw`\$&`), 'g');
    const escaped = JSON.stringify(value).slice(1, -1);
    str = str.replace(pattern, () => escaped);
  }

  return JSON.parse(str) as Record<string, unknown>;
}
