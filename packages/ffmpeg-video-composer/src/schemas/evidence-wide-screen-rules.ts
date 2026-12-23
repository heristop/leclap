import type { ScopeRuleFinding } from '../core/scopes';

// The rules of a compare viewport shown one capture after the other (`reveal: "sequence"`) or with a close-up of a region
// (`sides[].closeUp`). Part of the mode rules (evidence-mode-rules.ts), Node only.

interface WideView {
  walkthrough: boolean;
  name: string;
  base: string;
  sides: unknown[];
  keys: Record<string, unknown>;
}

// Keys a sequence does not read: it plays the two captures one after the other, whole, with no hold to zoom or slow.
const SEQUENCE_UNUSED = ['slowmo', 'zoom', 'spotlight'];

function sequenceKeysFindings(view: WideView): ScopeRuleFinding[] {
  if (view.walkthrough || view.keys.reveal !== 'sequence') return [];

  return SEQUENCE_UNUSED.filter((key) => view.keys[key] !== undefined).map((key) => ({
    path: `${view.base}.${key}`,
    code: 'evidence_sequence_keys_unused',
    message: `${key} has no effect in a sequence: it plays the before then the after, whole, with no hold`,
    hint: `Remove ${key}, or drop "reveal": "sequence". A closeUp on both sides shows a region large.`,
    severity: 'warn' as const,
  }));
}

function hasCloseUp(side: unknown): boolean {
  return typeof side === 'object' && side !== null && (side as { closeUp?: unknown }).closeUp !== undefined;
}

// A close-up compares two regions: one on a single side draws nothing, and a walkthrough has nothing to compare.
function closeUpFindings(view: WideView): ScopeRuleFinding[] {
  const given = view.sides.flatMap((side, index) => (hasCloseUp(side) ? [index] : []));

  if (view.walkthrough) {
    return given.map((index) => ({
      path: `${view.base}.sides[${index}].closeUp`,
      code: 'evidence_walkthrough_keys_unused',
      message: 'closeUp has no effect in a walkthrough: it sets two captures one above the other',
      hint: 'Point at the region with the focus of a step, or set "mode": "compare".',
      severity: 'warn' as const,
    }));
  }

  if (view.sides.length !== 2 || given.length !== 1) return [];

  const missing = 1 - given[0];

  return [
    {
      path: `${view.base}.sides[${missing}].closeUp`,
      code: 'evidence_close_up_sides',
      message: `viewport ${JSON.stringify(view.name)} has a closeUp on side ${given[0] + 1} only: a close-up shows the two regions together`,
      hint: `Give side ${missing + 1} a closeUp too, or remove the other one.`,
      severity: 'error',
    },
  ];
}

/** What a sequence ignores, and a close-up that has nothing to be compared with. */
export function wideScreenFindings(view: WideView): ScopeRuleFinding[] {
  return [...sequenceKeysFindings(view), ...closeUpFindings(view)];
}
