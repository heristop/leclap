// Kinetic block rules: a font whose advances the word/glyph layout can read, glyphs it can measure, the
// counter's numbers, and `maxLines` measured on the copy as the lowering lays it out.

import type { TemplateDescriptor } from '../schemas/template.schemas';
import { FONT_ADVANCES } from '@/core/font-advances.generated';
import { isFontRef } from '@/core/fonts';
import { templateFontSpecs } from '@/core/html/template-fonts';
import { KINETIC_PRESET_DEFAULTS } from '@/core/kinetic/presets';
import { measureBundled } from '@/core/kinetic/layout';
import { layoutWithin } from '@/core/kinetic/fit';
import { kineticFontFile, resolveKinetic } from '@/core/kinetic/resolve';
import { timingFrame } from '@/core/timing/context';
import { splitEmoji } from '@/core/emoji-clusters';
import type { ValidationError } from './validation/types';
import { sectionCase, withVariables, type CasedSection } from './validation/drawn-text';

type KineticInput = NonNullable<
  Extract<NonNullable<TemplateDescriptor['sections']>[number], { kinetic?: unknown }>['kinetic']
>[number];

// The characters of the copy the font's advance table can't measure (spaces and emoji excepted): one of
// them stops the word/glyph layout, and the block draws nothing.
function unmeasurable(file: string, text: string): string[] {
  const chars = splitEmoji(text)
    .filter((segment) => !segment.emoji)
    .flatMap((segment) => segment.text.match(/\S/gu) ?? [])
    .filter((char) => /\S/.test(char) && measureBundled(file, char, 100) === null);

  return [...new Set(chars)];
}

function glyphErrors(block: KineticInput, file: string, unit: string, path: string): ValidationError[] {
  if (block.preset === 'counter' || unit === 'line' || !Object.hasOwn(FONT_ADVANCES, file)) return [];

  return Object.entries(block.text).flatMap(([locale, text]) => {
    const chars = unmeasurable(file, text);

    if (chars.length === 0) return [];

    return [
      {
        path: `${path}.text.${locale}`,
        message: `${chars.map((char) => `"${char}"`).join(', ')} can't be measured in ${file}, so this block would draw nothing`,
        code: 'kinetic_glyph_unmeasurable',
        hint: 'Replace the character, pick a bundled font that draws it, or set unit to "line".',
        suggestion: 'line',
        kind: 'judgement' as const,
      },
    ];
  });
}

// `maxLines`: the copy laid out as the lowering lays it out, wrapped at maxWidth, may take that many lines.
function lineErrors(block: KineticInput, at: Placed, template: TemplateDescriptor): ValidationError[] {
  if (block.maxLines === undefined || block.preset === 'counter') return [];

  const { path, section } = at;
  const frame = { ...timingFrame(template, {}), duration: 0, seed: 0 };
  const variables = template.global?.variables as Record<string, unknown> | undefined;

  return Object.entries(block.text).flatMap(([locale, authored]) => {
    const text = sectionCase(section, withVariables(authored, variables));
    const lines = layoutWithin(resolveKinetic(block, frame, text), text)?.layout.lines.length ?? 0;

    if (lines <= (block.maxLines as number)) return [];

    return [
      {
        path: `${path}.text.${locale}`,
        message: `the copy wraps onto ${lines} lines at this size and width; the block takes ${block.maxLines}`,
        code: 'kinetic_too_many_lines',
        hint: 'Shorten the copy, or lower the size.',
        kind: 'judgement' as const,
      },
    ];
  });
}

// A `{ family }` font that names neither a declared face nor a bundled family: there is no file to draw with.
function unknownFamilyErrors(block: KineticInput, file: string, path: string, declared: Set<string>) {
  if (!isFontRef(block.font) || declared.has(block.font.family.trim().toLowerCase())) return [];

  if (Object.hasOwn(FONT_ADVANCES, file)) return [];

  return [
    {
      path: `${path}.font`,
      message: `"${block.font.family}" is neither a global.fonts family nor a bundled font, so it can't be drawn`,
      code: 'kinetic_font_unmeasurable',
      hint: 'Declare the family in global.fonts, or use a bundled font id (e.g. "bebas", "oswald").',
      kind: 'judgement' as const,
    },
  ];
}

// Word/glyph layout needs the advance table of a bundled font; counter needs its numbers.
function kineticBlockErrors(block: KineticInput, path: string, declared: Set<string>): ValidationError[] {
  const errors: ValidationError[] = [];
  const unit = block.unit ?? KINETIC_PRESET_DEFAULTS[block.preset].unit;
  const file = kineticFontFile(block.font);
  const name = isFontRef(block.font) ? block.font.family : (block.font ?? file);

  errors.push(...unknownFamilyErrors(block, file, path, declared));

  if (errors.length === 0 && block.preset !== 'counter' && unit !== 'line' && !Object.hasOwn(FONT_ADVANCES, file)) {
    errors.push({
      path: `${path}.font`,
      message: `"${name}" is not a bundled font, so ${unit}s can't be laid out; use a bundled font id or unit "line"`,
      code: 'kinetic_font_unmeasurable',
      hint: 'Use a bundled font id (e.g. "bebas", "oswald"), or set unit to "line".',
      suggestion: 'line',
      kind: 'judgement',
    });
  }

  errors.push(...glyphErrors(block, file, unit, path));

  if (block.preset === 'counter' && !block.counter) {
    errors.push({
      path: `${path}.counter`,
      message: 'the counter preset needs counter.from and counter.to',
      code: 'invalid_kinetic',
      hint: 'Add counter: { "from": <number>, "to": <number> } to this block.',
      kind: 'judgement',
    });
  }

  return errors;
}

// A block that cannot be laid out reports why; one that can is then measured against its maxLines.
// Where a block sits: its path, and the section whose case its copy is drawn in.
type Placed = { path: string; section: CasedSection };

function blockErrors(block: KineticInput, at: Placed, template: TemplateDescriptor): ValidationError[] {
  const declared = new Set(templateFontSpecs(template.global).map((spec) => spec.family.trim().toLowerCase()));
  const errors = kineticBlockErrors(block, at.path, declared);

  return errors.length > 0 ? errors : lineErrors(block, at, template);
}

export function kineticErrors(template: TemplateDescriptor): ValidationError[] {
  return (template.sections ?? []).flatMap((section, index) =>
    'kinetic' in section && section.kinetic
      ? section.kinetic.flatMap((block, k) =>
          blockErrors(block, { path: `sections[${index}].kinetic[${k}]`, section }, template)
        )
      : []
  );
}
