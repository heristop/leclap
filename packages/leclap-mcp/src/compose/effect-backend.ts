import type { ValidationError } from 'ffmpeg-video-composer';

// `type: "effect"` sections are rendered by a host-supplied `EffectRenderer`. @leclap/mcp ships none, so a
// template that carries one cannot be validated or composed here; the look belongs in an HTML layer.
export const EFFECT_BACKEND_UNAVAILABLE = 'effect_backend_unavailable';
export const EFFECT_BACKEND_MESSAGE =
  '"effect" sections need a host renderer, and @leclap/mcp ships none. Animate the look with an HTML layer ' +
  '(inputs[].type "html" with a motion map) instead.';

type Json = Record<string, unknown>;
type EffectBackendError = {
  isError: true;
  content: [{ type: 'text'; text: string }];
  structuredContent: { valid: false; errors: ValidationError[] };
};

function isRecord(value: unknown): value is Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// The first `effect` section path in a section list, descending into nested sections (partials, groups).
function findEffect(sections: unknown, prefix: string, depth: number): string | undefined {
  if (!Array.isArray(sections) || depth > 16) return undefined;

  for (const [index, section] of sections.entries()) {
    if (!isRecord(section)) continue;
    const at = `${prefix}.${index}`;

    if (section.type === 'effect') return at;
    const nested = findEffect(section.sections, `${at}.sections`, depth + 1);

    if (nested) return nested;
  }

  return undefined;
}

function effectPath(template: Json): string | undefined {
  const own = findEffect(template.sections, 'sections', 0);

  if (own || !Array.isArray(template.partials)) return own;

  for (const [index, partial] of template.partials.entries()) {
    const nested = isRecord(partial) ? findEffect(partial.sections, `partials.${index}.sections`, 0) : undefined;

    if (nested) return nested;
  }

  return undefined;
}

/** The refusal for a template that holds an `effect` section, or undefined when it holds none. */
export function effectBackendError(template: Json): EffectBackendError | undefined {
  const at = effectPath(template);

  if (!at) return undefined;
  const errors: ValidationError[] = [{ path: at, message: EFFECT_BACKEND_MESSAGE, code: EFFECT_BACKEND_UNAVAILABLE }];

  return {
    isError: true,
    content: [{ type: 'text', text: `${EFFECT_BACKEND_UNAVAILABLE}: ${EFFECT_BACKEND_MESSAGE} (${at})` }],
    structuredContent: { valid: false, errors },
  };
}
