// The prose of the comparison layout (layout.schemas.ts), keyed by the dotted path of each key inside it
// ('panes.trim.from'). Attached by describeSchemaDocs() (schema-docs.ts) where a JSON schema is built, so it
// stays out of the browser's eager load. `focus` and `spotlight` share their `rects` and `space` schemas: one
// entry (under `focus`) describes both.

import { WALKTHROUGH_DOCS } from './layout-walkthrough.docs';

// A pane's cursor takes the walkthrough cursor's keys: the same prose, under `panes.`. A pane has no steps, so no
// `synthesize`.
const PANE_CURSOR_DOCS = Object.fromEntries(
  Object.entries(WALKTHROUGH_DOCS)
    .filter(([path]) => path.startsWith('cursor.') && path !== 'cursor.synthesize')
    .map(([path, prose]) => [`panes.${path}`, prose])
);

export const COMPARISON_DOCS: Record<string, string> = {
  ...PANE_CURSOR_DOCS,
  'panes.cursor.hold':
    'keep (default): the pointer stays on the frozen picture, apart from the frame the hold freezes on, which never ' +
    'carries a click ripple nor a pressed pointer. fade: the pointer is drawn after the hold, on the held picture: it ' +
    'fades out over about 0.25 s as the hold starts, stays hidden through it and fades back in as the capture plays on; ' +
    'a press after the hold then clicks where it lands. A build without loop draws no hold and no cursor.',
  'panes.cursor':
    "A pointer drawn over this pane's capture from a recorded track, with the walkthrough cursor's keys. It is " +
    'drawn on the trimmed capture after the slow motion (timed on the capture clock, then slowed with it) and before the fit, the hold ' +
    'and the zoom, so each carries it (a hold freezes it without its blur trail, its ripple or its press); in a ' +
    "wipe each pane keeps its own and the reveal shows the visible side's. Needs the capture size " +
    '([cursor_unavailable] without it).',
  '':
    'Two captures side by side, before then after, with an optional hold (a freeze), a focus zoom, slow ' +
    'motion, a spotlight and an outline. Both panes run the same chain, so they stay in step; the section ' +
    'duration is derived from the layout.',
  type: 'Selects the comparison layout: two captures side by side on the section frame.',
  panes:
    'Exactly two panes, before then after. Each takes a capture (`source`) and may trim its start, set its fit, ' +
    'round its corners and carry a label and a chip.',
  'panes.source':
    'A pane source: the name of another section (its pictureUrl, videoUrl, recorded clip or ' +
    "backgroundColor), this section's own name (its own background/clip), a media URL or path " +
    '(.png/.jpg/.webp = still image, anything else = video), or a #RRGGBB colour.',
  'panes.trim': 'Where the pane starts reading its capture: `from` seconds are skipped first.',
  'panes.trim.from': 'Seconds skipped at the start of the capture before the pane plays it (default 0).',
  'panes.fit':
    'How the capture fills its pane: contain (default) keeps the whole capture and letterboxes it; cover ' +
    'crops it to fill. A focus zoom needs contain.',
  'panes.radius': 'Corner radius of the pane in px, 0 to 64 (default 0: square corners).',
  'panes.size':
    'Capture size [w, h] in pixels, used only when the host cannot probe the source; the focus and the ' +
    'spotlight need a known size. Never used to redact: a pane `redact` needs the probed size.',
  'panes.label': 'Caption drawn in a pill centred above the pane, as written (no placeholders).',
  'panes.chip': 'Short badge on one line, 16 px right of the label pill and on its baseline, drawn as written.',
  'panes.accent': 'Colour of the label pill and the chip of this pane (default #f96f99 before, #9298fb after).',
  'panes.redact':
    "Rects of this pane's capture to pixelate, in capture pixels (at most 8). They are pixelated before the pane " +
    'is trimmed, slowed, fitted, zoomed or held, so no frame shows the pixels under them, whatever the zoom does. ' +
    'Needs the probed capture size: the pane source must be a `--video` binding the host can probe. A declared ' +
    '`size` is never used to redact, and a pane without a probed size stops the render (`redact_unavailable`).',
  'panes.redact.x': 'Left edge of the rect, in capture pixels.',
  'panes.redact.y': 'Top edge of the rect, in capture pixels.',
  'panes.redact.w': 'Width of the rect, in capture pixels, at least 1 (rounded outward to even pixels).',
  'panes.redact.h': 'Height of the rect, in capture pixels, at least 1 (rounded outward to even pixels).',
  'panes.crop':
    'The region of the capture this pane shows, in capture pixels: a close-up. It is grown to the shape of the pane, ' +
    'around its centre and inside the capture, so the picture fills the pane without stretching; cut after the ' +
    'redaction. A crop takes no focus, spotlight, outline, cursor nor wipe (comparison_crop_alone), and one that ' +
    'leaves the probed capture stops the render (comparison_rect_outside_source).',
  'panes.crop.x': 'Left edge of the region, in capture pixels (0 or more).',
  'panes.crop.y': 'Top edge of the region, in capture pixels (0 or more).',
  'panes.crop.w': 'Width of the region, in capture pixels, at least 2.',
  'panes.crop.h': 'Height of the region, in capture pixels, at least 2.',
  redactBlock: "Pixelation block size of every pane's `redact`, in capture pixels, 4 to 64 (default 16).",
  orientation:
    'auto (default) follows the captures: captures taller than wide make portrait panes, narrow and centred. ' +
    'landscape or portrait forces one.',
  reveal:
    'side-by-side (default) shows both panes at once. wipe shows one pane over the room of both: the before ' +
    'plays, then a divider sweeps across it from the right in 0.8 s (at most half the hold; `wipe` sets the ' +
    'direction, timing and look) to uncover the after, on the hold start (after the overview pass), or centred ' +
    'in the pass without a hold. A wipe with per-pane focus.rects, ' +
    'spotlight.rects or outline.rects is refused with comparison_wipe_rects: give one shared rect. A wipe whose ' +
    'panes declare different sizes is refused with comparison_wipe_sizes: both captures must be the same size.',
  wipe:
    'The look and timing of a wipe, read only with reveal "wipe" (on a side-by-side comparison it is refused with ' +
    'comparison_wipe_unused): the edge the after enters from, how long and how the edge moves, and what rides it. ' +
    'The wipe runs on the fitted capture, never over the letterbox (on the whole pane for a cover, or with focus ' +
    'frame "pane").',
  'wipe.from':
    'The edge the after enters from: right (default, the edge sweeps right to left), left, top or bottom (the edge ' +
    "sweeps along the height). The labels stay above the pane; from the left, the after's pill moves to the left " +
    "and the before's to the right.",
  'wipe.duration':
    'Seconds the edge takes to cross the capture (default 0.8), above 0: always at most half the hold (half the ' +
    'focus pass without a hold) and at least one frame.',
  'wipe.ease':
    'How the edge moves: in-out (default, a cubic ease in and out: slow, fast, soft), out (fast, then settles) ' +
    'or linear (even speed).',
  'wipe.divider':
    'The line on the edge, or false for none. Default white at 0.9 opacity, 2 px at 1280 wide (3 px at 1080p), ' +
    'with a dark keyline (black at 0.25, 1 px at 1280 wide) on either side so it reads on a light capture; it ' +
    'fades in over the first 3 frames of the sweep and out over the last 4.',
  'wipe.divider.1.color': 'Colour of the divider (default #FFFFFF), drawn at 0.9 opacity; also the handle knob.',
  'wipe.divider.1.width': 'Width of the divider in px at 1280 wide, above 0 and at most 16 (default 2).',
  'wipe.shadow':
    'A soft shadow the after casts on the before along the edge (default true): black at 0.16 opacity on the ' +
    'edge falling off over about 30 px at 1280 wide, faded with the divider. false draws none.',
  'wipe.handle':
    'A round knob on the divider, a third of the way across the capture, with two chevrons pointing along the ' +
    "sweep (default false); it fades in once the edge has left the capture's end and out before it reaches the other, so it is never cut and never leaves the line. Drawn from generated images: a segment that takes no extra input, or a build without fade, " +
    'draws a plain divider with no shadow or handle and reports comparison_wipe_degraded.',
  duration: 'Seconds of each capture shown, above 0 and at most 60, before the slow motion and the hold are added.',
  still:
    'Shows one frame of each capture for the whole `duration`: the one that many seconds after its trim. The cues ' +
    '`hold` and `hold-end` mark the section start and end. It takes no hold, slow motion, focus, spotlight, outline, ' +
    'cursor nor wipe (comparison_still_alone).',
  hold: 'Freezes both panes on one source frame for a while: `at` picks the frame, `for` sets how long it holds.',
  'hold.at':
    'Seconds from the start of the shown capture where the picture freezes, read after the slow-motion stretch.',
  'hold.for': 'Seconds the freeze lasts, above 0 and at most 10 (rounded to whole frames).',
  focus:
    'A zoom that pushes into a rectangle of the capture while the hold shows it, then back out. Needs a ' +
    'known capture size and the contain fit.',
  'focus.rect':
    'The rectangle [x, y, w, h] the focus zooms into, in capture pixels (or frame pixels with space ' +
    '"canvas"). Required unless `rects` gives one per pane.',
  'focus.rect#1': 'A rectangle [x, y, w, h]: its left and top edges, then its width and height, in pixels.',
  'focus.rects':
    'One rectangle per pane, [before, after], replacing `rect`: each pane zooms on (or spotlights) its own ' +
    'region, with its own scale and centre.',
  'focus.space':
    'How the rect is read: source (default) in capture pixels, followed through the pane fit and the focus ' +
    'zoom; canvas in output-frame pixels, against the first pane and repeated on the other.',
  'focus.at': 'Seconds when the zoom is fully in (default: the hold start, or one ramp in without a hold).',
  'focus.until':
    'Seconds when the zoom starts to leave (default: the hold end, or one ramp before the end of the pass without ' +
    'a hold).',
  'focus.ramp': 'Seconds the smoothstep push takes on the way in and again on the way out (default 0.4).',
  'focus.scale': 'Zoom factor from 1 to 4 (default: the factor that fits the rect in the pane).',
  'focus.mode':
    'focus (default) plays the focus pass only; overview-then-focus first plays the plain captures for ' +
    '`duration` seconds, then the focus pass (slow motion, hold and zoom).',
  'focus.delay':
    'Seconds into the hold before the zoom ramps in; the zoom then stays inside the hold and leaves when it ' +
    'ends (`at` and `until` are derived). Needs a hold.',
  'focus.padding':
    'Pane pixels kept around the rect: the zoom stops where the rect and this margin fill the pane, capping ' +
    '`scale`.',
  'focus.frame':
    'What the zoom scales: capture (default) zooms the capture inside its fitted box; pane zooms the whole ' +
    'pane, letterbox included.',
  'focus.follow':
    'What the zoom camera follows. region (default): the rect. cursor: each pane follows its own pointer ' +
    '(panes[].cursor): it pushes in on a dwell or a click, holds inside the dead zone, pans or pulls out on a long ' +
    "move and pulls back after `idle`. before or after: both panes follow that pane's pointer. The camera stays " +
    "still on the whole capture through the hold, so the hold's marks land where they are drawn; the overview pass " +
    'stays plain, and the rect, at, until, delay, padding and frame are not read. A pane without a cursor keeps the ' +
    'rect ([comparison_follow_unavailable]).',
  'focus.deadZone':
    'follow: how far the pointer may move from the centre of the window, as a share of its size on each axis, ' +
    'before the camera moves (default 0.3).',
  'focus.idle':
    'follow: seconds without a move or a click before the camera pulls back to the whole capture (default 1.5).',
  'focus.minDwell':
    'follow: seconds the pointer must stay slow after a move for the camera to push in on it (default 0.4).',
  'focus.easing':
    'follow: how each camera move eases. ease (default): the eased curve. spring: a damped spring that settles ' +
    'with a bounded overshoot, never past the capture.',
  'focus.damping': 'The spring damping ratio, 0.75 to 2 (default 0.8, about 1.5 % overshoot; from 1, none).',
  slowmo:
    'Plays `span` seconds of both captures from `at` at `factor` speed; the stretch lengthens the section by ' +
    'the extra time.',
  'slowmo.at': 'Seconds from the start of the shown capture where the slow motion begins.',
  'slowmo.span': 'Seconds of capture played slowly (or quickly); the section grows by the stretch.',
  'slowmo.factor': 'Playback speed of the slow-motion span: 0.5 is half speed, 2 is double speed; 1 is rejected.',
  spotlight:
    'Veils each pane except a rectangle, so the eye goes to it: enabled for the hold and faded in and out ' +
    'over 0.24 s.',
  'spotlight.rect':
    'The rectangle [x, y, w, h] left clear while the rest of each pane is veiled, in capture pixels (or ' +
    'frame pixels with space "canvas"). Required unless `rects` gives one per pane.',
  'spotlight.dim': 'Peak opacity of the veil around the rect, above 0 and below 1 (default 0.5).',
  'spotlight.color': 'Colour of the veil around the rect (default #000000).',
  'spotlight.follow':
    'true draws the veils on each pane before the zoom: they show for the whole hold (no fade) and move with ' +
    'the zoom (default false). Needs a hold.',
  outline:
    'A square frame around a rectangle of each pane, drawn before the zoom for the whole hold, so it moves ' +
    'and grows with the zoom. Needs a hold.',
  'outline.rects':
    'One rectangle per pane, [before, after], each [x, y, w, h] in capture pixels: the region that pane ' +
    'frames, zooms on or spotlights.',
  'outline.colors': 'Stroke colour of each frame, [before, after] (default: the pane accents).',
  'outline.thickness': 'Stroke width in px at 1280 wide and at zoom 1, from 1 to 32 (default 3).',
  geometry:
    'Where the panes sit, in px at a 1280-wide reference scaled with the frame. Unset keys keep the defaults ' +
    'of the orientation.',
  'geometry.padding': 'Side margin in px at 1280 wide, between the frame edge and the outer pane edges.',
  'geometry.gap': 'Px between the two panes at 1280 wide (default 32).',
  'geometry.top': 'Px above the panes at 1280 wide, the label band included.',
  'geometry.bottom': 'Px below the panes at 1280 wide, kept free under the pair.',
  'geometry.labelHeight':
    'Height of the label pill band in px at 1280 wide (default 36); it sits 16 px above the pane.',
  'geometry.pane':
    'A fixed pane size [w, h] in px at 1280 wide, the pair centred (the portrait default); "fit" sizes it to the room between top and bottom, at the aspect of the first pane `size` (the height gives way when two panes would not fit the frame width; no room left is `comparison_pane_collapsed`).',
  'geometry.arrange':
    'row (default): the panes sit side by side. stack: the before above the after, each as wide as the padding ' +
    'leaves (or a fixed `pane`, centred), `gap` px apart, which leaves room for a label over the second. For wide, ' +
    'flat pictures: a table row, a toolbar, a close-up of a line. Not with a wipe (comparison_stack_wipe); ' +
    '`columns` is read in a row only.',
  'geometry.columns':
    'Fixed (portrait) panes only: outer (default) centres the pair; right puts each pane at the left of its half ' +
    '(at padding and padding + half the rest) with room for a column at its right, and `gap` then spaces a pane from its column.',
  'geometry.letterbox': 'Colour behind a capture that does not fill its pane (default #000000).',
  'geometry.border': 'Px of a square border just outside each pane, under the labels, 0 to 8 (default 0: none).',
  'geometry.borderColor': 'Colour of the pane border drawn by `border` (default #323337).',
  'geometry.portrait': 'Geometry keys used instead of the shared ones when the panes are portrait.',
  'geometry.landscape': 'Geometry keys used instead of the shared ones when the panes are landscape.',
  labels: 'Style of every label and chip: font, sizes and text colours, sizes in px at 1280 wide.',
  'labels.font': 'Font of the labels and chips: a registry or declared family (default Rubik).',
  'labels.size': 'Label font size in px at 1280 wide, 8 to 200 (default 20).',
  'labels.chipSize': 'Chip font size in px at 1280 wide, 8 to 200 (default 20).',
  'labels.color': 'Text colour of the labels, drawn on the accent pill (default #14141F).',
  'labels.chipColor': 'Text colour of the chips (default #FFFFFF).',
};
