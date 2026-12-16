import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { FOCUS_LOOK_BOUNDS, FOCUS_LOOKS } from './focus-looks';

function px(max: number) {
  return z.number().min(0).max(max);
}

function group<T extends z.ZodRawShape>(shape: T, description: string) {
  return z.object(shape).partial().strict().describe(description);
}

// The look of the walkthrough spotlight (schemas/focus-looks.ts): a preset, and the keys that adjust one value of it.
export const SPOTLIGHT_LOOK_KEYS = {
  look: z
    .enum(FOCUS_LOOKS)
    .describe(
      'The walkthrough spotlight look: rounded (the house default: the rest dimmed at 0.3 and drained of colour, a ' +
        'rounded soft-edged hole, a light bounce on arrival), classic (black at 0.5 around a square hole), soft ' +
        '(rounded without corners nor bounce), ring (rounded with a brand ring) or lift (ring with the region raised ' +
        'over a shadow). Each key below adjusts one value of it.'
    ),
  desaturate: z.number().min(0).max(1).describe('How much colour the rest of the capture loses, 0 to 1 (0.85).'),
  radius: px(FOCUS_LOOK_BOUNDS.radius.max).describe('Corner radius of the hole in px, 0 to 40 (rounded: 14).'),
  feather: px(FOCUS_LOOK_BOUNDS.feather.max).describe('Soft edge of the hole in px, 0 to 30 (rounded: 10).'),
  settle: z.number().min(0).max(1).describe('The bounce of the region on arrival, 0 to 1 (rounded: 0.4, lift: 0.6).'),
  glide: z.boolean().describe('Glide the hole from one region to the next (true), or fade out and in.'),
  ring: group(
    {
      width: px(FOCUS_LOOK_BOUNDS.ringWidth.max).describe('Stroke in px, 0 to 8 (0: no ring; ring and lift: 2).'),
      color: ColorToken.describe('Colour of the ring and its glow (#7C83FD).'),
      glow: z.number().min(0).max(1).describe('Strength of the glow, 0 to 1 (0.55).'),
      delay: z.number().min(0).max(FOCUS_LOOK_BOUNDS.ringDelay.max).describe('Seconds after the dim, 0 to 1 (0.08).'),
    },
    'The ring around the region (the ring and lift looks).'
  ),
  lift: group(
    {
      scale: z
        .number()
        .min(FOCUS_LOOK_BOUNDS.liftScale.min)
        .max(FOCUS_LOOK_BOUNDS.liftScale.max)
        .describe('Scale the region rises to, 1 to 1.06 (lift: 1.02).'),
      shadow: z.number().min(0).max(1).describe('Strength of its shadow, 0 to 1 (lift: 0.35).'),
    },
    'The region raised over a shadow (the lift look).'
  ),
};
