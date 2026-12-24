// The prose of the walkthrough layout (layout-walkthrough.schemas.ts), keyed by the dotted path of each key inside
// it ('trim.from'). Attached by describeSchemaDocs() (schema-docs.ts) where a JSON schema is built, so it stays
// out of the browser's eager load.

export const WALKTHROUGH_DOCS: Record<string, string> = {
  '':
    'One capture shown whole in a pane of the section frame, as the evidence walkthrough shows it: redacted ' +
    'first, trimmed, fitted with a letterbox and laid on the section background. It plays for the section ' +
    'options.duration.',
  type: 'Selects the walkthrough layout: one capture in a single pane on the section frame.',
  source:
    'The capture: a media URL or path (.png/.jpg/.webp = still image, anything else = video) or a `--video` ' +
    'binding name. Only a binding is probed for its size.',
  trim: 'Where the pane starts reading its capture: `from` seconds are skipped first.',
  'trim.from': 'Seconds skipped at the start of the capture before the pane plays it (default 0).',
  size:
    'Capture size [w, h] in pixels, used to fit the capture only when the host cannot probe the source. Never ' +
    'used to redact: a `redact` needs the probed size.',
  redact:
    'Rects of the capture to pixelate, in capture pixels (at most 8). They are pixelated before the capture is ' +
    'trimmed or fitted, so no frame shows the pixels under them. Needs the probed capture size: the source must ' +
    'be a `--video` binding the host can probe; without one the render stops (`redact_unavailable`).',
  'redact.x': 'Left edge of the rect, in capture pixels (an integer, 0 or more).',
  'redact.y': 'Top edge of the rect, in capture pixels (an integer, 0 or more).',
  'redact.w': 'Width of the rect, in capture pixels, at least 1 (rounded outward to even pixels).',
  'redact.h': 'Height of the rect, in capture pixels, at least 1 (rounded outward to even pixels).',
  redactBlock: 'Pixelation block size of the `redact` rects, in capture pixels, 4 to 64 (default 16).',
  geometry:
    'Where the pane sits, in the px every other size of the template is written in: they grow with ' +
    '`global.resolution`, so the pane keeps its place beside the texts. Unset keys default to 0, so with ' +
    'no geometry the pane fills the frame. A pane left 2 px or less either way is refused ' +
    '(walkthrough_pane_collapsed).',
  'geometry.padding': 'Px between each side of the frame and the pane (default 0).',
  'geometry.top': 'Px between the frame top and the pane, room for a header (default 0).',
  'geometry.bottom': 'Px between the pane and the frame foot, room for a caption (default 0).',
  'geometry.pane':
    'A fixed pane size [w, h] in px, placed at padding, top; replaces the size the padding, top and bottom leave.',
  'geometry.letterbox': 'Colour behind a capture that does not fill its pane (default #000000).',
  'geometry.radius':
    'Corner radius of the screen in px, 0 to 64 (default 0: square). The capture itself is rounded, so no letterbox ' +
    'is drawn round it (with a capture of unknown size, the pane is rounded instead); its dim, focus marks, zoom ' +
    'and cursor are cut by the same corners. Without alphamerge in the FFmpeg build it stays square, with a ' +
    '[walkthrough_radius_unavailable] warning.',
  focus:
    'Points at a region of the capture at each step, drawn on the composed frame. A step without a rect shows the ' +
    'whole capture: the mark fades out (the dim lifts, the zoom pulls back), then back in at the next region. ' +
    'Needs the capture size (probed, or the declared `size`); without it, or without drawbox (zoompan for the ' +
    'zoom) in the FFmpeg build, the pane renders plain with a [walkthrough_focus_unavailable] warning.',
  'focus.style':
    'highlight: a soft-cornered box that settles onto the region with the step and glides to the next region. ' +
    'spotlight: the pane dimmed around the region, the feathered hole settling with the step and gliding to the ' +
    'next region. zoom: a camera that grows the region where it sits, reading the redacted capture, then pulls ' +
    'out and pushes in to the next region. Marks release before the section ends.',
  'focus.steps':
    '1 to 12 steps, read in time order. Each holds its region from its `at` until the next step, or the end of the ' +
    'section.',
  'focus.steps.at': 'Section seconds where the step starts: the mark eases toward its region over `ramp`.',
  'focus.steps.rect': 'The region to point at, in capture pixels; leave it out to show the whole capture.',
  'focus.steps.rect.x': 'Left edge of the region, in capture pixels (0 or more).',
  'focus.steps.rect.y': 'Top edge of the region, in capture pixels (0 or more).',
  'focus.steps.rect.w': 'Width of the region, in capture pixels (at least 1).',
  'focus.steps.rect.h': 'Height of the region, in capture pixels (at least 1).',
  'focus.ramp':
    'Seconds the mark takes to ease in or glide at each step, a release two thirds of it (default 0.3, the ' +
    'caption fade; 0.4 for the zoom, whose camera travels).',
  'focus.color':
    'Colour of the highlight box (default #7C83FD) or of the spotlight dimming (default #000000), in every look.',
  'focus.thickness': 'Stroke of the highlight box in px, 1 to 32 (default 3); the spotlight ignores it.',
  'focus.dim':
    'Darkness of the spotlight around the region, between 0 and 1 exclusive (classic: 0.5; the other looks: 0.3); ' +
    'highlight ignores it.',
  'focus.scale': 'Zoom factor of the zoom style, 1 to 4 (default: fits the region); the other styles ignore it.',
  'focus.padding':
    'Pane px the zoom keeps around the region, 0 to 400: it stops where the region and this margin fill the ' +
    'pane, and `scale` becomes its most. The other styles ignore it.',
  'focus.follow':
    'What the zoom camera follows. region (default): the step regions. cursor: the pointer of `cursor` (its track, ' +
    'or the one it synthesizes): the camera pushes in to `scale` (default 2) around it where it dwells or clicks, ' +
    'holds while it moves within the dead zone, pans when it moves further within the window, pulls out on a longer ' +
    'move and back to the whole capture after `idle`. Step regions then no longer place the camera: they only lead a ' +
    'synthesized pointer. It moves with a caption or after it has been read (1 s), never while it is read, holds a ' +
    'view 1 s at least, and makes at most 12 moves. Without a cursor it follows the steps ' +
    '([walkthrough_follow_unavailable]). The other styles ignore it.',
  'focus.deadZone':
    'follow cursor: how far the pointer may move from the centre of the window, as a share of its size on each ' +
    'axis, before the camera moves, above 0 to 0.5 (default 0.3).',
  'focus.idle':
    'follow cursor: seconds without a move or a click before the camera pulls back to the whole capture (default 1.5).',
  'focus.minDwell':
    'follow cursor: seconds the pointer must stay slow (under 5 % of the capture width a second) after a move for ' +
    'the camera to push in (default 0.4); a click pushes in at once.',
  'focus.easing':
    'How the zoom camera moves: ease (default) eases in and out on a cubic curve; spring settles like a damped ' +
    'spring with a slight overshoot (under 3 %, zoompan keeps the window inside the capture).',
  'focus.damping': 'The spring damping ratio, 0.75 to 2 (default 0.8, about 1.5 % overshoot; from 1, none).',
  'focus.look':
    'How the spotlight looks: a preset that gives every value below, each key given adjusting one of them. ' +
    'classic (default): the dim as it always was, black at 0.5 around a square hole with a feathered edge. ' +
    'soft: dimmed at 0.3 and drained of colour (0.85), the region keeps its colours, square and crisp. ' +
    'rounded: soft with a rounded (14 px), soft-edged (10 px) hole and a light bounce on arrival (settle 0.4). ' +
    'ring: rounded with a 2 px #7C83FD ring and its glow arriving just after the dim. lift: ring with the region ' +
    'rising (1.02) over a shadow (0.35), and a fuller bounce (settle 0.6). The highlight and the zoom ignore it.',
  'focus.desaturate':
    'How much colour the rest of the pane loses, 0 (none) to 1 (grey); a look past classic only (soft: 0.85).',
  'focus.radius': 'Corner radius of the hole in px, 0 to 40; a look past classic only (rounded: 14).',
  'focus.feather': 'Soft edge of the hole in px, 0 to 30 (0: crisp); a look past classic only (rounded: 10).',
  'focus.glide':
    'true: the hole glides from one region to the next over 0.5 s; false: it fades out, then in. A look past ' +
    'classic only (default true).',
  'focus.ring': 'A ring around the region, following its glides; a look past classic only.',
  'focus.ring.width': 'Stroke in px, 0 to 8 (0: no ring; ring and lift: 2).',
  'focus.ring.color': 'Colour of the stroke and its glow (default #7C83FD).',
  'focus.ring.glow': 'Strength of the glow around the stroke, 0 to 1 (default 0.55).',
  'focus.ring.delay': 'Seconds the ring arrives after the dim, from 4 % larger, 0 to 1 (default 0.08).',
  'focus.lift': 'The region rising off the pane over its shadow; a look past classic only.',
  'focus.lift.scale': 'Scale the region rises to, 1 to 1.06 (1: no rise; lift: 1.02).',
  'focus.lift.shadow': 'Strength of the shadow under the region, 0 to 1 (0: none; lift: 0.35).',
  'focus.settle':
    'The light bounce of the region as it arrives, 0 to 1: it grows to 1 + 0.0375 × settle, springs slightly past ' +
    'and holds; it comes back as the hole glides away. A look past classic only (rounded and ring: 0.4; lift: 0.6).',
  cursor:
    'A pointer drawn over the capture from a recorded track, under the focus marks: it glides (smoothed, never ' +
    'overshooting) between pixels, presses and ripples on each click, and fades when idle. Under the zoom focus ' +
    'style it is drawn on the capture the camera films, so it rides and scales with the zoom. Needs the capture ' +
    'size; without it the pane renders plain with a [cursor_unavailable] warning.',
  'cursor.track':
    'The track { version: 1, size: [w, h], events: [{ t, x, y, type: move|down|up, kind? }] }: seconds from the ' +
    'capture start, capture pixels; kind (arrow, hand, ibeam, grab, grabbing, crosshair, not-allowed, resize-x, resize-y) is the page cursor from that event on. Or the name of ' +
    'a track the host loaded (the CLI: the track file a content file names). Optional only with `synthesize: true`.',
  'cursor.synthesize':
    'true: with no `track`, make one from the `focus` steps: the pointer starts in the first region, glides to each ' +
    'region (40% across, 45% down, landing 0.15 s after the step starts), presses and releases 0.12 s later, and rests; ' +
    'a step without a region leaves it in place, one too short for a glide and a click gets the glide only. A given ' +
    '`track` always wins; `offset` does not apply. Needs the capture size and a `focus`; otherwise [cursor_unavailable]. Default false.',
  'cursor.visible':
    'false draws no cursor and warns nothing, whatever the track (a viewport hiding a house cursor). Default true.',
  'cursor.offset': 'Seconds added to every event time, -2 to 2 (default 0), to line the track up with the capture.',
  'cursor.skin':
    'The pointer drawn: arrow (default), arrow-light (white on a dark rim, for dark interfaces), arrow-bold (a third ' +
    'larger, a thick dark outline), arrow-round (a tailless dart), arrow-sketch (pen strokes), dot (a solid point), ' +
    'touch (a translucent fingertip), or a page cursor: hand (a pointing hand), ibeam (text), grab, grabbing, ' +
    "crosshair, not-allowed, resize-x, resize-y. Or the project's own image, { image, hotspot }: a PNG or still WebP; SVG refused; at most 512 px a " +
    'side, that the host loaded under the image string (the CLI: a file inside the project; the engine never opens ' +
    'it), the hotspot [x, y] in its pixels. Its longer side is drawn at the cursor height, with the press, the ' +
    'shadow and the quarter-pixel placement of the built-in skins; not loaded, the arrow is drawn ' +
    '([cursor_skin_unavailable]).',
  'cursor.follow':
    'pointer (default): always the chosen skin. page: the page cursor the track recorded picks it (the chosen skin ' +
    'for arrow, the skin of the same name for any other kind), cut on the frame of the event, at most 48 switches a section.',
  'cursor.size': 'Size factor, 0.5 to 4 (default 1: a little over an OS pointer at the capture scale, 18 px at least).',
  'cursor.color': "Body colour of the skin (default: the skin's own, #111111 for arrow, #ffffff for the light ones).",
  'cursor.outline': "Rim colour around the skin and the ripple (default: the skin's own, #ffffff for arrow).",
  'cursor.shadow': 'A soft drop shadow under the skin, not the ripple ring (default true).',
  'cursor.smoothing': 'off (the recording as is), low, medium (default) or high: how softly the cursor glides.',
  'cursor.click': 'What a click shows: the press of the sprite and a ripple ring at the hotspot.',
  'cursor.click.effect': 'ripple (default): a ring grows and fades at the hotspot; none: no ring.',
  'cursor.click.pressScale': 'How small the sprite gets while pressed, 0.5 to 1 (default 0.85; 1: no press).',
  'cursor.click.color': 'Colour of the ripple ring (default #7C83FD).',
  'cursor.click.sound':
    'true or { volume }: a soft click at each press (at most 24 a section), generated by the engine, never a file. ' +
    'volume is its peak, 0.01 to 1 (default 0.063, about -24 dBFS). Off by default: the render is then unchanged. ' +
    'A press after a comparison pane freezes on its hold makes no sound (unless its cursor has hold fade); an overview then focus clicks on both plays.',
  'cursor.idle':
    'Fades the cursor out after `after` seconds without an event (default 1.5) over `fade` seconds (default 0.25), ' +
    'back in before the next one; false keeps it on from its first appearance to the end.',
  'cursor.motionBlur':
    'true or { threshold } (output px per frame, 2 to 200, default 12): a move at or past that leaves a short ' +
    'trail of three fading ghosts, for at most 24 fast moves a clip ([cursor_blur_capped] past them). The speed ' +
    'is read at rest: unzoomed under a zoom, slowed on a slowed comparison pane. Default off.',
  'cursor.loop':
    'true or { duration } (seconds, 0.1 to 5, default 0.6): over the last duration of the clip the cursor glides ' +
    'back to its first position, eased like the spring, so the clip loops; skipped ([cursor_loop_skipped]) when ' +
    'the clip is shorter than twice that or longer than the span the cursor follows.',
};
