import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { WIPE_EASES, WIPE_FROM } from './layout.schemas';

// The keys of the `evidence.motion.wipe` group: how a viewport with `reveal: "wipe"` wipes, handed to the comparison
// layout's `wipe` (layout.schemas.ts). Spread into the group of schemas/evidence.schemas.ts. The house defaults
// (right, 0.8 s, in-out, a handle, white) are the evidence-comparison partial's.

export const WIPE_MOTION_KEYS = {
  from: z
    .enum(WIPE_FROM)
    .describe('The edge the after enters from (default right); a viewport may turn it with wipeFrom.'),
  duration: z
    .number()
    .gt(0)
    .max(10)
    .describe('Seconds the edge takes to cross the capture (default 0.8), at most half the hold.'),
  ease: z.enum(WIPE_EASES).describe('How the edge moves: in-out (default), out or linear.'),
  handle: z.boolean().describe('A round knob with two chevrons on the divider (default true).'),
  color: ColorToken.describe('Colour of the divider and the knob (default #FFFFFF).'),
};
