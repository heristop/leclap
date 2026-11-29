// The prose of the stroke graphics fields (graphics-stroke.schemas.ts). Attached by describeSchemaDocs()
// (schema-docs.ts), keyed by schema then path.

export const STROKE_DOCS: Record<string, Record<string, string>> = {
  cornerStrokeFields: {
    exit:
      'How it leaves before `until` (or the end of the section when `until` is unset): fade (opacity to ' +
      '0), retract (the stroke undraws in its trace order), expand (grows ~4% outward while fading; ' +
      'frame/corners), none (holds to the cut). Default: fade for frame and underline, expand for ' +
      'corners.',
    exitDuration: 'Seconds the exit takes on $smooth (default: 60% of the entrance, between 0.15 and 0.35).',
    target:
      'What the strokes frame instead of the whole frame: "layer:<i>", "pane:<i>", "text:<i>" or a {x, ' +
      'y, w, h} rectangle in px or frame fractions. They sit `clearance` px outside it, clamped inside ' +
      'the frame.',
    frame:
      'With target "pane:<i>" on a comparison layout: a rectangle [x, y, w, h] of that capture, in ' +
      'capture pixels. Same as target {pane, rect}.',
    clearance: 'With `target`. Px between the target edge and the strokes (default 24; negative = inside it).',
    paneInset:
      "With a pane rectangle (target `pane:<i>` and `frame`, or {pane, rect}): px between the drawn frame's outer edge " +
      'and the pane edge where the rectangle reaches it. 0 sits on the edge, positive keeps the frame inside, ' +
      'negative runs past it (never off the video, nor beyond the middle of the gap to the other pane; it can ' +
      'cover the label row). Unset: the rectangle keeps 8 px inside, so the frame sits at 8 - clearance.',
    radius:
      'Corner radius in px (default 0 = square corners); raised to the thickness when smaller. Rounded ' +
      'corners are anti-aliased arcs generated at their exact size.',
    contrast:
      'Keeps the strokes readable on any background. auto (default): on a known solid background an ' +
      'unset colour becomes light or dark ink by its luminance, and a low-contrast colour or an unknown ' +
      'background (footage, images) gets a soft offset shadow. shadow: always the shadow. none: as ' +
      'authored.',
    trace:
      'together (all four brackets extend at once), clockwise (they start one after another from the ' +
      'top-left; default), fade (no draw-on, they fade in at full length).',
    spread:
      'Size the bracket rectangle starts at relative to its rest size: 1.08 = they close in from 108% ' +
      'onto the subject on the entrance curve (default 1.06; 1 = no travel).',
  },
  frameStrokeFields: {
    trace:
      'How the outline draws on, always starting at the top-left corner: path (one head travels ' +
      'clockwise at constant speed, default), split (two heads leave the top-left and meet ' +
      'bottom-right), sides (each side in turn takes a quarter of the time), fade (no draw-on, fades ' +
      'in).',
  },
  underlineStrokeFields: {
    caps: 'Line ends: round (anti-aliased half discs, default) or square.',
    settle:
      'Overshoot of the draw-on as a fraction of the width: the line runs that much past its end, then ' +
      'settles back (default 0.03; 0 = none).',
  },
};
