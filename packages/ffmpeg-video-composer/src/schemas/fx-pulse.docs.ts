// The prose of the strobe row (fx-pulse.schemas.ts): a row of FX_DOCS (fx-docs.ts).
import type { FxDoc } from './fx-primitives.schemas';
import type { strobe } from './fx-pulse.schemas';

export const strobeDoc = {
  params: {
    mode:
      'flash: brightness spikes toward the light colour (default). flicker: irregular, seeded dips toward black, like an old projector. ' +
      'rgb: tints cycling red, green and blue (the colour is ignored).',
    rate:
      'Pulses per second, 0.5–12 (default 2). The engine never fires more than 3 in any second (photosensitivity): ' +
      'a higher rate renders at 3 and validate_template warns (fx_strobe_rate).',
    width:
      'How long a pulse stays on, as a share of the gap between pulses (default 0.3; flicker draws each dip between 1 frame and twice this).',
    jitter:
      'Irregularity of the gaps, seeded: each gap is lengthened by up to this share of itself, never shortened, so the cap holds (default 0 for flash and rgb, 0.8 for flicker).',
  },
  intent: {
    summary:
      'A pulse train on the target: brightness spikes, irregular projector dips or cycling colour tints, switched on per frame and capped at 3 pulses a second with a bounded luminance change (the strobes of one section are merged into one capped train, and none fires in the first third of a second of a section); the picture between pulses is untouched, byte for byte.',
    useWhen:
      'a drop, a hype section or a countdown needs a pulse; an old-film or broken-light mood (flicker); a club or glitch accent (rgb)',
    avoidWhen:
      'calm or elegant pieces; long passes over faces; audiences sensitive to flashing (keep the pass short, or leave it out); stacking it with other hits on the same beat',
    vary: 'mode sets the character; rate and width set the pulse; jitter makes it irregular; intensity sets how far each pulse reaches (never past 0.3 of the way to the colour); colour tints a flash ("$color.accent"; an @alpha on it only lowers the strength); duration, repeat + every place the passes on beats; target pulses only part of the frame.',
    reduced: 'absent (a flashing effect; reduced motion drops it)',
  },
} satisfies FxDoc<(typeof strobe)['params']>;
