// The tuned form of a look: `{ preset, strength, options }` (engine schemas/retro-look.schemas.ts). The
// editor keeps the preset as `look` (a string, as every look picker writes it) and the rest as `lookTune`, so
// a template opened and saved keeps its strength and options. The retro look options panel is read off the
// engine schema, like the fx parameter panel (fx-params.ts). Pure, UI-free.

import { RETRO_LOOK_OPTIONS, RETRO_LOOK_PRESETS } from 'ffmpeg-video-composer/src/schemas/retro-look.schemas.ts';
import type { LookInput } from 'ffmpeg-video-composer/src/core/types.d.ts';
import { fieldsOf, type ParamField } from './fx-params';

/** A look's strength and options; absent when the look is a bare preset. */
export interface LookTune {
  strength?: number;
  options?: Record<string, unknown>;
}

type RetroPreset = (typeof RETRO_LOOK_PRESETS)[number];

const RETRO = new Set<string>(RETRO_LOOK_PRESETS);

/** True for the looks that take options (the retro looks). */
export function isTunableLook(preset: string | undefined): preset is RetroPreset {
  return preset !== undefined && RETRO.has(preset);
}

function isEmpty(tune: LookTune | undefined): boolean {
  return tune?.strength === undefined && (tune?.options === undefined || Object.keys(tune.options).length === 0);
}

/** The strength and options of a descriptor look, or undefined for a bare preset. */
export function lookTuneFrom(look: LookInput | undefined): LookTune | undefined {
  if (look === undefined || typeof look === 'string') return undefined;

  const tune: LookTune = {
    ...(look.strength === undefined ? {} : { strength: look.strength }),
    ...(look.options === undefined ? {} : { options: { ...look.options } }),
  };

  return isEmpty(tune) ? undefined : tune;
}

/** The descriptor look: the bare preset when nothing is tuned, else `{ preset, strength?, options? }`. */
export function lookDescriptor(preset: string | undefined, tune: LookTune | undefined): LookInput | undefined {
  if (preset === undefined) return undefined;

  if (isEmpty(tune)) return preset;

  return {
    preset,
    ...(tune?.strength === undefined ? {} : { strength: tune.strength }),
    ...(tune?.options && Object.keys(tune.options).length > 0 ? { options: tune.options } : {}),
  };
}

/** The tune with `strength` or one option set (undefined removes it); undefined once nothing is left. */
export function withLookOption(tune: LookTune | undefined, key: string, value: unknown): LookTune | undefined {
  const next = key === 'strength' ? withStrength(tune, value as number | undefined) : withOption(tune, key, value);

  return isEmpty(next) ? undefined : next;
}

function withStrength(tune: LookTune | undefined, strength: number | undefined): LookTune {
  const { strength: _drop, ...rest } = tune ?? {};

  return strength === undefined ? rest : { ...rest, strength };
}

function withOption(tune: LookTune | undefined, key: string, value: unknown): LookTune {
  const options = { ...tune?.options };

  if (value === undefined) delete options[key];

  if (value !== undefined) options[key] = value;

  return {
    ...(tune?.strength === undefined ? {} : { strength: tune.strength }),
    ...(Object.keys(options).length > 0 ? { options } : {}),
  };
}

const FIELD_CACHE = new Map<string, ParamField[]>();

/** The option controls of a retro look, from the engine schema ([] for a look without options). */
export function retroLookFields(preset: string | undefined): ParamField[] {
  if (!isTunableLook(preset)) return [];

  const cached = FIELD_CACHE.get(preset);

  if (cached) return cached;

  const fields = fieldsOf(RETRO_LOOK_OPTIONS[preset].shape);

  FIELD_CACHE.set(preset, fields);

  return fields;
}

/** An enum control's string back to the schema's value (the film cadences are numbers). */
export function lookOptionValue(raw: string): string | number {
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}
