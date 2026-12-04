import { z } from 'zod';

// `repeat` on a section: one copy of the section per item of a declared list field, expanded before
// validation and build (core/repeat.ts), so the rest of the engine only sees the copies.
export const RepeatSchema = z
  .object({
    over: z
      .string()
      .regex(/^[\w.]+$/)
      .describe('The list to repeat over: a declared list field (`viewports`) or an enclosing scope (`item.tags`).'),
    as: z
      .string()
      .regex(/^\w+$/)
      .optional()
      .describe('The name each item goes by in `{{ <as>.<path> }}` placeholders (default "item").'),
  })
  .strict()
  .describe(
    'Repeat this section once per item of a list field. `{{ item.<path> }}` takes the item value, `{{ item.index }}` ' +
      'its zero-based position. A copy of section `n` is named `n_<index>` unless the name holds an item placeholder.'
  );

export type Repeat = z.infer<typeof RepeatSchema>;

// `$when` on a section: kept only when every test holds (core/section-when.ts); the repeat pass strips it.
export const SectionWhenSchema = z
  .union([z.string(), z.array(z.string()).min(1).max(8)])
  .describe(
    'Keep this section only when every test holds: `name`, `!name`, `name=value`; names are declared fields or repeat scopes (`item.mode`).'
  );

// `$when` on an element of a section (graphics, inputs, filters) or of `global.animations`: the section gate, one
// element at a time (core/repeat-gate.ts `gateElements`).
export const ElementWhenSchema = z
  .union([z.string(), z.array(z.string()).min(1).max(8)])
  .describe(
    'Keep this element only when every test holds: `name`, `!name`, `name=value`; names are declared fields or repeat scopes (`item.price`).'
  );

/** The `$when` field an element schema spreads in. */
export const ELEMENT_WHEN = { $when: ElementWhenSchema.optional() };
