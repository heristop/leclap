import type { Template, Project } from '@/src/types';
import { fieldInputValues } from '@leclap/creative-kit/editor';
import { expandCatalogPartials } from '@/src/templates/catalog';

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

  for (const [key, value] of Object.entries(formData)) {
    const pattern = new RegExp(`{{ ${key} }}`.replace(/[-\\^$*+?.()|[\]{}]/g, String.raw`\$&`), 'g');
    const escaped = JSON.stringify(String(value)).slice(1, -1);
    str = str.replace(pattern, () => escaped);
  }

  return JSON.parse(str) as Record<string, unknown>;
}
