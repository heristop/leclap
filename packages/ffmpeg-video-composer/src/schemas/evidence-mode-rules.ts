import { coerceScalar } from '../core/fields/coerce';
import type { ScopeRuleFinding } from '../core/scopes';

// The cross-key rules of the `evidence` block for a viewport's mode: its sides, its steps and the keys a walkthrough
// does not read. Part of evidenceScopeRule (schemas/evidence-rules.ts), Node only.

const DEFAULT_CLIP_SECONDS = 6;
// The partial's `captionFade` (evidence-walkthrough.json, pinned by a test). A caption's opacity keys are at,
// at + fade, next - fade, next (the last one ends at clipSeconds), and the engine needs them strictly increasing:
// a step lasts more than two fades, and the last one more than one before the clip ends.
export const CAPTION_FADE = 0.3;
const MIN_STEP_SPACING = 2 * CAPTION_FADE;
// motion.zoom.ramp's default for a zoom focus (WALKTHROUGH_ZOOM_RAMP in layout-walkthrough.schemas.ts).
const ZOOM_RAMP = 0.4;
// The walkthrough layout's `focus.ramp` range, (0, 2] (layout-walkthrough.schemas.ts): narrower than the 0 to 5 a
// comparison zoom takes from motion.zoom.ramp.
const ZOOM_RAMP_MAX = 2;
const EPSILON = 1e-9;
// Keys the walkthrough partial does not read: it explains one capture by its steps, with no hold to freeze, slow or
// zoom, and nothing to wipe.
const WALKTHROUGH_UNUSED = ['freeze', 'slowmo', 'zoom', 'spotlight', 'reveal', 'wipeFrom'];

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

// Seconds or m:ss, read as the `time` field type does; null when it is neither.
function timeOf(raw: unknown): number | null {
  if (raw === undefined) return null;

  const coerced = coerceScalar({ name: 'time', type: 'time' }, raw);

  return coerced.ok && typeof coerced.value === 'number' ? coerced.value : null;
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
    clipSeconds: timeOf(keys.clipSeconds) ?? DEFAULT_CLIP_SECONDS,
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

// A title as its text field reads it (core/fields/coerce.ts): a number or a boolean is text, blank text is none.
function titled(title: unknown): boolean {
  if (typeof title === 'number' || typeof title === 'boolean') return true;

  return typeof title === 'string' && title.trim() !== '';
}

// A compared side is named under its pane; a walkthrough draws no pane, so its sides need no title.
function paneTitleFindings(view: ViewportView): ScopeRuleFinding[] {
  if (view.walkthrough || view.sideCount !== 2) return [];

  return view.sides.flatMap((side: unknown, index: number): ScopeRuleFinding[] => {
    const pane = typeof side === 'object' && side !== null ? (side as Record<string, unknown>).pane : undefined;
    const title = typeof pane === 'object' && pane !== null ? (pane as Record<string, unknown>).title : undefined;

    if (titled(title)) return [];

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

// A step's focus points at a region of the walkthrough capture; a compare draws no step, so it points at nothing.
function focusUnusedFindings(view: ViewportView): ScopeRuleFinding[] {
  if (view.walkthrough || !Array.isArray(view.steps)) return [];

  return view.steps.flatMap((step: unknown, index: number): ScopeRuleFinding[] => {
    if (valueAt(step, 'focus') === undefined) return [];

    return [
      {
        path: `${view.base}.steps[${index}].focus`,
        code: 'evidence_focus_unused',
        message: `step ${index + 1} of viewport ${JSON.stringify(view.name)} points at a region, and a compare draws no step`,
        hint: 'Set "mode": "walkthrough" with one capture, or remove the focus.',
        severity: 'warn',
      },
    ];
  });
}

// A cursor track draws the pointer of a walkthrough's one capture; a compare does not draw it (yet).
function cursorUnusedFindings(view: ViewportView): ScopeRuleFinding[] {
  if (view.walkthrough) return [];

  return view.sides.flatMap((side: unknown, index: number): ScopeRuleFinding[] => {
    if (valueAt(side, 'cursor') === undefined) return [];

    return [
      {
        path: `${view.base}.sides[${index}].cursor`,
        code: 'evidence_cursor_unused',
        message: `side ${index + 1} of viewport ${JSON.stringify(view.name)} gives a cursor track, and a compare draws no cursor`,
        hint: 'Set "mode": "walkthrough" with one capture, or remove the cursor.',
        severity: 'warn',
      },
    ];
  });
}

interface Step {
  index: number;
  at: number;
}

// The steps whose `at` reads as a time, in the order written.
function stepsOf(view: ViewportView): Step[] {
  if (!view.walkthrough || !Array.isArray(view.steps)) return [];

  return view.steps.flatMap((step: unknown, index: number): Step[] => {
    const at = timeOf(typeof step === 'object' && step !== null ? (step as Record<string, unknown>).at : undefined);

    return at === null ? [] : [{ index, at }];
  });
}

function stepFinding(view: ViewportView, step: Step, code: string, message: string, hint: string): ScopeRuleFinding {
  return {
    path: `${view.base}.steps[${step.index}].at`,
    code,
    message: `step ${step.index + 1} of viewport ${JSON.stringify(view.name)} ${message}`,
    hint,
    severity: 'error',
  };
}

function stepEndFindings(view: ViewportView, step: Step): ScopeRuleFinding[] {
  if (step.at >= view.clipSeconds) {
    return [
      stepFinding(
        view,
        step,
        'evidence_step_after_clip',
        `sits at ${step.at}s, and the clip lasts ${view.clipSeconds}s`,
        'Move the step before the end of the clip, or raise clipSeconds.'
      ),
    ];
  }

  if (view.clipSeconds - step.at > CAPTION_FADE + EPSILON) return [];

  return [
    stepFinding(
      view,
      step,
      'evidence_step_near_end',
      `sits at ${step.at}s, too close to the end of a ${view.clipSeconds}s clip for its ${CAPTION_FADE}s fade`,
      `Move the step at least ${CAPTION_FADE}s before the end of the clip, or raise clipSeconds.`
    ),
  ];
}

function spacingWord(previous: Step, step: Step): string {
  if (step.at < previous.at) return 'comes before';

  if (step.at === previous.at) return 'is at the same time as';

  return 'is too close to';
}

function stepSpacingFindings(view: ViewportView, previous: Step | undefined, step: Step): ScopeRuleFinding[] {
  if (previous === undefined || step.at - previous.at > MIN_STEP_SPACING + EPSILON) return [];

  const how = spacingWord(previous, step);

  return [
    stepFinding(
      view,
      step,
      'evidence_steps_order',
      `(${step.at}s) ${how} step ${previous.index + 1} (${previous.at}s): a caption needs ${MIN_STEP_SPACING}s to fade in and out`,
      `List the steps in time order, each more than ${MIN_STEP_SPACING}s after the previous one.`
    ),
  ];
}

function stepTimingFindings(view: ViewportView): ScopeRuleFinding[] {
  const steps = stepsOf(view);

  return steps.flatMap((step, position) => [
    ...stepSpacingFindings(view, steps[position - 1], step),
    ...stepEndFindings(view, step),
  ]);
}

// The ramp of a walkthrough's zoom focus (motion.zoom.ramp, else its default); null when the viewport is not a
// walkthrough that zooms: compare viewports, other focus styles and walkthroughs whose steps give no focus.
function zoomRamp(merged: unknown, view: ViewportView): number | null {
  const focused = Array.isArray(view.steps) && view.steps.some((step) => valueAt(step, 'focus') !== undefined);

  if (!view.walkthrough || !focused || valueAt(merged, 'motion.focus') !== 'zoom') return null;

  const given = valueAt(merged, 'motion.zoom.ramp');

  return typeof given === 'number' ? given : ZOOM_RAMP;
}

function rampInRange(ramp: number): boolean {
  return ramp > 0 && ramp <= ZOOM_RAMP_MAX;
}

// motion.zoom.ramp reaches the walkthrough layout as is: refused once, at the config key, when a walkthrough would
// receive a ramp out of the layout's range (before the expanded section would refuse it at its own path).
function zoomRangeFindings(merged: unknown, views: ViewportView[]): ScopeRuleFinding[] {
  const ramp = views.map((view) => zoomRamp(merged, view)).find((value) => value !== null && !rampInRange(value));

  if (ramp === undefined || ramp === null) return [];

  return [
    {
      path: 'motion.zoom.ramp',
      code: 'evidence_focus_ramp',
      message: `a walkthrough zoom takes a ramp above 0 and at most ${ZOOM_RAMP_MAX}s, not ${ramp}s`,
      hint: `Set motion.zoom.ramp above 0 and at most ${ZOOM_RAMP_MAX}, or pick another motion.focus for the walkthrough.`,
      severity: 'error',
    },
  ];
}

// A zoom focus travels from one region to the next over motion.zoom.ramp: each step needs the whole ramp before the
// next step, or the end of the clip, or the camera never settles on its region.
function zoomRampFindings(merged: unknown, view: ViewportView): ScopeRuleFinding[] {
  const ramp = zoomRamp(merged, view);

  if (ramp === null || !rampInRange(ramp)) return [];

  const steps = stepsOf(view);
  const hint = `Space the steps more than motion.zoom.ramp (${ramp}s) apart and from the end of the clip, or lower motion.zoom.ramp.`;

  return steps.flatMap((step, position) => {
    const following = steps.at(position + 1);
    const end = following?.at ?? view.clipSeconds;

    if (end - step.at > ramp + EPSILON) return [];

    if (following) {
      const message = `(${following.at}s) comes ${ramp}s or less after step ${step.index + 1} (${step.at}s): the zoom needs its ${ramp}s ramp to reach a region`;

      return [stepFinding(view, following, 'evidence_focus_ramp', message, hint)];
    }

    const message = `sits at ${step.at}s, ${ramp}s or less before the end of the ${view.clipSeconds}s clip: the zoom needs its ${ramp}s ramp to reach the region`;

    return [stepFinding(view, step, 'evidence_focus_ramp', message, hint)];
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

function valueAt(holder: unknown, dotted: string): unknown {
  return dotted
    .split('.')
    .reduce<unknown>(
      (current, key) =>
        typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[key] : undefined,
      holder
    );
}

// The partial hands the engine a rect for each pane (focus.rects, spotlight.rects, outline.rects) when both sides
// have a highlight and the zoom or the spotlight targets the highlights, or the highlights follow the zoom. A wipe
// has one pane, and the engine refuses those rects (`comparison_wipe_rects`).
function perPaneRects(merged: unknown, view: ViewportView): boolean {
  if (view.sides.length !== 2 || !view.sides.every((side) => valueAt(side, 'highlight') !== undefined)) return false;

  return (
    valueAt(merged, 'motion.zoom.target') === 'highlight' ||
    valueAt(merged, 'motion.spotlight.target') === 'highlight' ||
    (valueAt(merged, 'highlight.follow') === true && valueAt(merged, 'highlight.show') !== false)
  );
}

function wipeHighlightFindings(merged: unknown, view: ViewportView): ScopeRuleFinding[] {
  if (view.walkthrough || view.keys.reveal !== 'wipe' || !perPaneRects(merged, view)) return [];

  return [
    {
      path: `${view.base}.reveal`,
      code: 'evidence_wipe_highlight',
      message: `viewport ${JSON.stringify(view.name)} wipes between the captures in one pane, but a highlight on each side would give each pane its own rect, which a wipe refuses`,
      hint: 'Drop "reveal": "wipe", or drop the highlight of a side (or the zoom, spotlight or highlight.follow that targets the highlights).',
      severity: 'error',
    },
  ];
}

// wipeFrom picks the edge a wipe enters from: on a side-by-side compare there is no wipe to turn.
function wipeUnusedFindings(view: ViewportView): ScopeRuleFinding[] {
  if (view.walkthrough || view.keys.wipeFrom === undefined || view.keys.reveal === 'wipe') return [];

  return [
    {
      path: `${view.base}.wipeFrom`,
      code: 'evidence_wipe_unused',
      message: `viewport ${JSON.stringify(view.name)} shows its captures side by side: wipeFrom turns only a wipe`,
      hint: 'Set "reveal": "wipe", or remove wipeFrom.',
      severity: 'warn',
    },
  ];
}

/** The mode of each viewport against its sides and steps, and the keys a walkthrough ignores. */
export function modeSideFindings(values: unknown, merged?: unknown): ScopeRuleFinding[] {
  const viewports = typeof values === 'object' && values !== null ? (values as Record<string, unknown>).viewports : [];

  if (!Array.isArray(viewports)) return [];

  const views = viewports.map((viewport: unknown, index: number) => viewOf(viewport, index));

  return [
    ...zoomRangeFindings(merged, views),
    ...views.flatMap((view) => [
      ...sidesFindings(view),
      ...paneTitleFindings(view),
      ...stepsUnusedFindings(view),
      ...focusUnusedFindings(view),
      ...cursorUnusedFindings(view),
      ...stepTimingFindings(view),
      ...zoomRampFindings(merged, view),
      ...walkthroughKeysFindings(view),
      ...wipeHighlightFindings(merged, view),
      ...wipeUnusedFindings(view),
    ]),
  ];
}
