// The prose of the fx targets and of the fields every fx primitive shares (fx.schemas.ts). Attached by
// describeSchemaDocs() (schema-docs.ts), keyed by schema then path.

export const FX_TARGET_DOCS: Record<string, Record<string, string>> = {
  FX_COMMON: {
    at: 'When the effect starts: seconds from the section start (default 0) or a time reference.',
    duration:
      'Seconds one pass takes (default per primitive, quicker at higher global.motion.energy). A ' +
      'surface or an ambient texture lasts its duration: set it to the section length to hold it (up to ' +
      '30).',
    ease:
      'Curve of one pass: a token ($smooth, $expo…), a named curve, cubic-bezier(…) or spring(…). ' +
      'Default per primitive.',
    until: 'Hard stop: nothing of the effect draws after this.',
    repeat: 'Number of passes (default 1).',
    every: 'Seconds from one pass start to the next when repeat > 1 (default: duration + 1.2).',
    color:
      'Light colour: "#rrggbb", a colour name or a theme token ("$color.accent"). Default: a warm white ' +
      "tinted by the theme's accent. Its @alpha is ignored: use intensity.",
    intensity:
      "Strength 0..1, mapped under the primitive's light ceiling (a sheen peaks at 0.35 alpha at 1; " +
      'default ~0.9). Keep ≤ 0.6 over skin.',
    seed:
      'Variation seed mixed with global.seed: picks the context defaults (tilt, width jitter) and the ' +
      'dither. Change it to re-roll an untuned effect; same seed, same pixels.',
    above: 'Draw above the section text (default: true on a text target, else false).',
  },
  FxGraphicSchema: {
    '':
      'A procedural light/texture primitive lowered at output resolution and clipped to its `target`. ' +
      'Every look parameter is open: tune profile, size, angle, path, colour, intensity, timing and ' +
      'seed so the effect fits this template instead of a stock look. Omitted fields derive from the ' +
      'target, theme and energy.',
  },
  FxPaneRectTargetSchema: {
    '': 'A rectangle of a comparison pane, in capture pixels: it follows the capture wherever the pane puts it.',
    pane: 'Pane of a `comparison` layout: 0 = before, 1 = after.',
    rect: 'A rectangle [x, y, w, h].',
    space:
      'source (default): pixels of the capture, followed through the pane fit and the focus zoom; ' +
      'canvas: output px.',
  },
  FxRectTargetSchema: {
    '': 'An explicit rectangle, e.g. the card or the video a light should live on.',
    x: 'Left edge: px or "iw*f" / "ih*f".',
    y: 'Top edge: px or "iw*f" / "ih*f".',
    w: 'Width: px or "iw*f" / "ih*f".',
    h: 'Height: px or "iw*f" / "ih*f".',
    radius: 'Corner radius in px (default 0); the effect is clipped to the rounded shape.',
  },
  FxTargetSchema: {
    '':
      'What the effect lives on; it never draws outside it. "frame": the whole frame (default). ' +
      '"pane:<i>": pane i of the section layout (split screen). "layer:<i>": options.layers[i] of a ' +
      'color_background. "text:<i>": kinetic block i, clipped to its letters. {x, y, w, h, radius}: a ' +
      'rectangle in px or frame fractions ("iw*0.5"), with rounded corners. {pane, rect, space}: a ' +
      'rectangle of a comparison pane in capture pixels (space "source", default) or frame pixels ' +
      '("canvas"), kept 8px inside the pane. Snapped inward to even pixels and clamped to the frame.',
  },
};
