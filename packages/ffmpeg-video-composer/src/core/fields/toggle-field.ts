// The on/off toggle among declared fields: the switch the builders show for an optional part (`"$when": "x=on"`).
// Shared by the creative kit's forms and the sample metadata, so every surface agrees with the engine.

export const TOGGLE_ON = 'on';
export const TOGGLE_OFF = 'off';

function isBag(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A toggle is an enum field whose options are exactly `on` and `off` (in any order) with a default of `on` or `off`.
 * Without that default the engine reads no answer as undefined (expand-sections givenOrDefault), so `x=on` fails and
 * the part drops: such a field is an ordinary required select, not a switch that would show "included".
 */
export function isToggleSpec(spec: unknown): boolean {
  if (!isBag(spec) || spec.type !== 'enum' || !Array.isArray(spec.options)) return false;

  const options = spec.options.map(String);
  const exact = options.length === 2 && options.includes(TOGGLE_ON) && options.includes(TOGGLE_OFF);

  return exact && (spec.default === TOGGLE_ON || spec.default === TOGGLE_OFF);
}
