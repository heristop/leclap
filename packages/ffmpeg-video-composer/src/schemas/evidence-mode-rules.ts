import type { ScopeRuleFinding } from '../core/scopes';

// The cross-key rules of the `evidence` block for a viewport's mode: its sides, its steps and the keys a walkthrough
// does not read. Part of evidenceScopeRule (schemas/evidence-rules.ts), Node only.

const DEFAULT_CLIP_SECONDS = 6;
// Keys the walkthrough partial does not read: it explains one capture by its steps, with no hold to freeze, slow or
// zoom.
const WALKTHROUGH_UNUSED = ['freeze', 'slowmo', 'zoom'];

interface ViewportView {
  walkthrough: boolean;
  name: string;
  base: string;
  sideCount: number | undefined;
  sides: unknown[];
  steps: unknown;
  clipSeconds: number;
  keys: Record<string, unknown>;
}

function viewOf(viewport: unknown, index: number): ViewportView {
  const keys = typeof viewport === 'object' && viewport !== null ? (viewport as Record<string, unknown>) : {};

  return {
    walkthrough: keys.mode === 'walkthrough',
    name: typeof keys.name === 'string' ? keys.name : '',
    base: `viewports[${index}]`,
    sideCount: Array.isArray(keys.sides) ? keys.sides.length : undefined,
    sides: Array.isArray(keys.sides) ? keys.sides : [],
    steps: keys.steps,
    clipSeconds: typeof keys.clipSeconds === 'number' ? keys.clipSeconds : DEFAULT_CLIP_SECONDS,
    keys,
  };
}

function sidesFindings(view: ViewportView): ScopeRuleFinding[] {
  const name = JSON.stringify(view.name);
  const path = `${view.base}.sides`;

  if (!view.walkthrough && view.sideCount === 1) {
    return [
      {
        path,
        code: 'evidence_mode_sides',
        message: `viewport ${name} compares two captures but has one`,
        hint: 'Add the before capture first, or set "mode": "walkthrough" to explain this one capture',
        severity: 'error',
      },
    ];
  }

  if (view.walkthrough && view.sideCount === 2) {
    return [
      {
        path,
        code: 'evidence_mode_sides',
        message: `viewport ${name} is a walkthrough of one capture but has two`,
        hint: 'Keep only the capture to explain, or set "mode": "compare"',
        severity: 'error',
      },
    ];
  }

  return [];
}

// A compared side is named under its pane; a walkthrough draws no pane, so its sides need no title.
function paneTitleFindings(view: ViewportView): ScopeRuleFinding[] {
  if (view.walkthrough || view.sideCount !== 2) return [];

  return view.sides.flatMap((side: unknown, index: number): ScopeRuleFinding[] => {
    const pane = typeof side === 'object' && side !== null ? (side as Record<string, unknown>).pane : undefined;
    const title = typeof pane === 'object' && pane !== null ? (pane as Record<string, unknown>).title : undefined;

    if (typeof title === 'string' && title !== '') return [];

    return [
      {
        path: `${view.base}.sides[${index}].pane.title`,
        code: 'evidence_pane_title',
        message: `side ${index + 1} of viewport ${JSON.stringify(view.name)} has no pane title`,
        hint: 'Give each compared side a pane.title, or set "mode": "walkthrough" to explain one capture.',
        severity: 'error',
      },
    ];
  });
}

function stepsUnusedFindings(view: ViewportView): ScopeRuleFinding[] {
  if (view.walkthrough || !Array.isArray(view.steps) || view.steps.length === 0) return [];

  return [
    {
      path: `${view.base}.steps`,
      code: 'evidence_steps_unused',
      message: `viewport ${JSON.stringify(view.name)} compares two captures: its steps draw only in a walkthrough`,
      hint: 'Set "mode": "walkthrough" with one capture, or remove the steps.',
      severity: 'warn',
    },
  ];
}

function stepAfterClipFindings(view: ViewportView): ScopeRuleFinding[] {
  if (!view.walkthrough || !Array.isArray(view.steps)) return [];

  return view.steps.flatMap((step: unknown, index: number): ScopeRuleFinding[] => {
    const when = typeof step === 'object' && step !== null ? (step as Record<string, unknown>).at : undefined;

    if (typeof when !== 'number' || when < view.clipSeconds) return [];

    return [
      {
        path: `${view.base}.steps[${index}].at`,
        code: 'evidence_step_after_clip',
        message: `step ${index + 1} of viewport ${JSON.stringify(view.name)} sits at ${when}s, and the clip lasts ${view.clipSeconds}s`,
        hint: 'Move the step before the end of the clip, or raise clipSeconds.',
        severity: 'error',
      },
    ];
  });
}

function walkthroughKeysFindings(view: ViewportView): ScopeRuleFinding[] {
  if (!view.walkthrough) return [];

  return WALKTHROUGH_UNUSED.filter((key) => view.keys[key] !== undefined).map((key) => ({
    path: `${view.base}.${key}`,
    code: 'evidence_walkthrough_keys_unused',
    message: `${key} has no effect in a walkthrough: it explains one capture by its steps, with no hold`,
    hint: `Remove ${key}, or set "mode": "compare".`,
    severity: 'warn' as const,
  }));
}

/** The mode of each viewport against its sides and steps, and the keys a walkthrough ignores. */
export function modeSideFindings(values: unknown): ScopeRuleFinding[] {
  const viewports = typeof values === 'object' && values !== null ? (values as Record<string, unknown>).viewports : [];

  if (!Array.isArray(viewports)) return [];

  return viewports.flatMap((viewport: unknown, index: number) => {
    const view = viewOf(viewport, index);

    return [
      ...sidesFindings(view),
      ...paneTitleFindings(view),
      ...stepsUnusedFindings(view),
      ...stepAfterClipFindings(view),
      ...walkthroughKeysFindings(view),
    ];
  });
}
