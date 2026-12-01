// The prose of the glass, resolve, chromatic, mosaic, zoom-blur, mirror, fisheye and echo rows (fx-surface.schemas.ts): a row of FX_DOCS each (fx-docs.ts).
import type { FxDoc } from './fx-primitives.schemas';
import type { chromatic, echo, fisheye, glass, mirror, mosaic, resolve, zoomBlur } from './fx-surface.schemas';

export const glassDoc = {
  params: {
    tone: 'dark: smoked glass for light text (its brightest point stays dark enough for white text at ≥ 4.5:1); light: milk glass for dark text (its darkest point stays light enough for #1A1A1A text at ≥ 4.5:1). Default dark.',
    frost:
      "Frost blur σ as a share of the card's short side (default ~0.08–0.12, at most 40 px): 0.03 = clear glass, 0.2 = heavy frost where nothing behind is legible.",
    saturation: 'Colour kept from what is behind the glass (default ~0.45–0.65): 0 = neutral grey glass.',
    highlight:
      'Strength of the top-lit edge highlight (a 1 px rim, 2 px from a 1080 px short side; default ~0.6–0.85, peaking at 0.35 alpha at 1). 0 = no rim.',
    ramp: 'Seconds the card takes to frost in and to clear out (default 0.3, at least 4 frames).',
  },
  intent: {
    summary:
      'A frosted glass panel on the target rectangle (blurred, toned and desaturated footage behind it, a top-lit edge, rounded corners from the target radius) that keeps the text on it legible: a lower third, a name card or a caption plate.',
    useWhen: 'text sits over footage or a busy photo and needs a plate that still shows the scene',
    avoidWhen: 'flat colour backgrounds (a plain card is cleaner); more than one glass panel per beat',
    vary: 'tone (smoked or milk), frost (clear to heavy), saturation, colour + intensity (tint toward the theme), highlight (edge light), ramp (how it lands); the target radius sets the corners. Duration is how long it stays.',
    reduced: 'unchanged (it does not move; it still frosts in and out over its ramp)',
  },
} satisfies FxDoc<(typeof glass)['params']>;

export const resolveDoc = {
  params: {
    blur: "Starting defocus σ as a share of the target's short side (default ~0.035–0.055, e.g. 8 px on a 180 px logo box), eased to 0 frame by frame.",
    scale: 'Starting scale, settling to 1 (default 1.03–1.05). 1 = no scale.',
    fade: 'Share of the duration the element takes to become opaque (default 0.55).',
  },
  intent: {
    summary:
      'A logo or title resolves into place: the target region starts defocused, slightly enlarged and dissolved into a soft glow of itself, then sharpens (per-frame blur steps, no visible step), settles to scale 1 and becomes opaque. Before `at` the target shows that glow.',
    useWhen: 'an intro logo, a brand lock-up or a one-word title lands on a calm card',
    avoidWhen:
      'text that already has a kinetic entrance (pick one); over moving footage (the region is processed as a rectangle with a feathered edge)',
    vary: 'blur and scale set how far out of focus it starts (intensity 0..1 scales both); fade sets when it becomes solid; duration and ease set the landing ($expo crisp, $gentle soft); target a layer:<i> or a rectangle around the logo.',
    reduced: 'a plain cross-fade from the glow into the sharp element (no defocus steps, no scale)',
  },
} satisfies FxDoc<(typeof resolve)['params']>;

export const chromaticDoc = {
  params: {
    shift:
      "Red/blue offset at the hit as a share of the target's short side (default ~0.008–0.014, e.g. 7 px on 720p; at least 1 px at the hit whenever intensity > 0), each plane pushed the opposite way; it settles to 0 over the pass on the ease.",
    angle:
      'Direction of the split in degrees (0 = horizontal, red left and blue right; 90 = vertical; default a seeded tilt within ±15 of horizontal).',
    jitter:
      'Frame-by-frame wobble of the split direction, seeded (0 = a clean straight split, default; 1 = up to ±60° per frame, a glitchy, nervous hit).',
  },
  intent: {
    summary:
      'A chromatic aberration hit: the red and blue planes of the target split apart at the start of each pass and snap back to the clean picture, the classic RGB-split accent on a cut, a drop or a word.',
    useWhen: 'a beat drop, a hard cut or a title slam needs a jolt; repeat + every rides the beat',
    avoidWhen:
      'calm or elegant pieces; faces in close-up for long passes; stacking it with a glitch look on the same beat',
    vary: 'shift sets how violent the hit is (0.005 subtle, 0.02+ loud); angle sets the direction; jitter turns a clean split into a glitchy one; duration and ease set how fast it settles; repeat + every pulse it on beats; target a layer or a rectangle to split only part of the frame.',
    reduced: 'absent (a flashing distortion; reduced motion drops it)',
  },
} satisfies FxDoc<(typeof chromatic)['params']>;

export const mosaicDoc = {
  params: {
    block:
      "Block edge at the start of a pass as a share of the target's short side (0.005–0.5; default a seeded 0.06–0.1, e.g. 58 px on 720p). Blocks are never under 2 px.",
    mode: "'resolve' (default): big blocks sharpen into the picture over the pass. 'pixelate': the picture breaks into blocks over the first 60% of the pass, then holds the full blocks. 'hold': the blocks stay put for the whole window, a redaction box.",
    steps:
      'How many block sizes a pass steps through (2–12, default 6): scale sizes cannot be animated, so each size is its own window. Fewer steps read as a chunkier, more 8-bit resolve.',
  },
  intent: {
    summary:
      'A pixelation of the target region: it resolves from big blocks into the sharp picture (an 8-bit entrance), pixelates away, or holds as a static mosaic over a rectangle to hide a face, a plate or a screen.',
    useWhen:
      'a retro entrance for a title, logo or clip; a censor box over something that must not be read (target a rectangle, mode hold)',
    avoidWhen: 'a calm, premium piece; stacking it with resolve or glass on the same element',
    vary: 'block sets how coarse it is (0.02 fine, 0.15+ chunky); mode picks entrance, exit or redaction; steps trades smoothness for the 8-bit stutter; duration and ease set the pace; target a layer or a rectangle to pixelate only part of the frame.',
    reduced:
      "absent for the default 'resolve' (pure motion); 'pixelate' and 'hold' show their full blocks, still (a redaction must stay hidden)",
  },
} satisfies FxDoc<(typeof mosaic)['params']>;

export const zoomBlurDoc = {
  params: {
    strength:
      'How far the outermost copy is upscaled at the hit, as a share of the frame (0.01–0.4; default a seeded 0.09–0.13, so edges streak by about 9–13 % of their distance from `center`). It holds at that peak for the first fifth of the pass, then settles to 0 on the ease. Intensity scales it.',
    center:
      'The point the streaks radiate from, as `{ x, y }` fractions of the target (0 = left / top, 1 = right / bottom; default the middle).',
    samples:
      'How many upscaled copies are blended (3–5, default 4). More copies make a smoother streak and cost one more exact zoom of the region per frame each, so the count is capped for devices.',
    smear:
      'Extra frames averaged over time during the pass (0–3, default 0 = off): `tmix` averages the last smear + 1 frames, so the streak trails the hit by that many frames and fast motion smears into it. Costs almost nothing, but ghosts moving subjects.',
  },
  intent: {
    summary:
      'A radial zoom blur: progressively upscaled copies of the target, cropped back to size and blended, so everything streaks away from a centre at the start of each pass, holds the streak for a few frames and snaps back to the clean picture. The hit on a drop or a cut.',
    useWhen: 'a beat drop, a hard cut or a title slam needs a jolt; repeat + every rides the beat',
    avoidWhen: 'calm or elegant pieces; long passes on faces; stacking it with a camera shake on the same beat',
    vary: 'strength sets how violent the hit is (0.05 subtle, 0.2+ violent); center aims it at a subject; samples trades smoothness for cost; duration and ease set how fast it settles; repeat + every pulse it on beats; target a layer or a rectangle to blur only part of the frame.',
    reduced: 'absent (a fast radial distortion; reduced motion drops it)',
  },
} satisfies FxDoc<(typeof zoomBlur)['params']>;

export const mirrorDoc = {
  params: {
    mode: 'horizontal: one side reflected across a vertical seam; vertical: top or bottom reflected across a horizontal seam; quad: both, a four-way kaleidoscope. Default horizontal on a wide target, vertical on a tall one.',
    side: 'Which side is the source: start = left (or top), end = right (or bottom). Default start.',
    seam: "Where the mirror axis sits, as a share of the target's width (or height) (default 0.5). Off-centre, the reflection reaches as far as the kept side and the rest stays as it was.",
  },
  intent: {
    summary:
      'A mirror: one side of the target reflected onto the other across a seam, or across both axes as a kaleidoscope, held for the duration. Symmetry out of any shot, with no new footage.',
    useWhen:
      'a dance, a skate trick or a crowd shot needs a punchy, symmetric beat; a transition beat between two cuts',
    avoidWhen:
      'faces or text (a mirrored word is unreadable, a mirrored face looks wrong); long holds on talking heads',
    vary: 'mode sets the symmetry (horizontal, vertical, quad); side picks which half survives; seam moves the axis off-centre; duration sets how long it holds; repeat + every flicker it on beats; target a layer or a rectangle to mirror only part of the frame.',
    reduced: 'unchanged (it does not move)',
  },
} satisfies FxDoc<(typeof mirror)['params']>;

export const fisheyeDoc = {
  params: {
    strength:
      'How hard the lens bulges, 0.05 (a hint of curve) to 1 (a wide-angle action-cam look). Default a seeded 0.45–0.65. The picture is zoomed in just enough that no empty corner ever shows, so a stronger bulge also crops more of the edges.',
    center:
      'Where the lens axis sits, as fractions of the target ({ x: 0.5, y: 0.5 } = its centre, the default): the point that stays put while the rest bows away from it. Off-centre, the crop leans toward that point.',
    curve:
      'Where the bulge builds, 0 = from the middle outward (a soft, even dome, the default 0.35 leans this way), 1 = mostly at the edges (a flat middle and sharply bent borders, a stronger fisheye).',
  },
  intent: {
    summary:
      'A fisheye: the target barrel-distorts as through an action-cam lens, straight lines bowing away from the lens axis, held for the duration. The skate and sports look, with no new footage.',
    useWhen:
      'an action shot, a skate trick or a POV wants a wide-angle, action-cam look; repeat + every bring it back in rhythm',
    avoidWhen:
      'faces in close-up (a bulged face is unflattering); text you need read near the edges; subtle, elegant pieces',
    vary: 'strength sets how hard it bulges (0.2 a hint, 0.7+ a full fisheye); curve moves the bulge between the middle and the edges; center puts the lens axis on the subject; duration sets how long it holds; repeat + every bring it back in rhythm; target a layer or a rectangle to distort only part of the frame.',
    reduced: 'unchanged (a still distortion does not move)',
  },
} satisfies FxDoc<(typeof fisheye)['params']>;

export const echoDoc = {
  params: {
    frames:
      'How many frames the trail reaches back, the current one included (2–8, default 4). More frames make a longer trail and cost a little more per frame (the cost grows with the count, and a ghost reads twice as far back), so the count is capped for devices.',
    decay:
      'How much each older frame weighs against the next one, as a ratio (0.1–0.95, default 0.6): low = a short, quickly fading trail, high = old frames almost as bright as the new one, a long, dense smear.',
    mode: 'trail (default): consecutive frames averaged with the newest heaviest, a smooth smear behind whatever moves. ghost: the same weights on every other frame, so the older copies stay separated from the subject and from each other like semi-transparent delayed copies, and reach twice as far back for the same `frames`.',
  },
  intent: {
    summary:
      'An echo: the moving parts of the target leave a fading trail of their own past frames behind them, while everything still stays sharp. Trail smears, ghost repeats; the rest frames between passes are the plain picture.',
    useWhen:
      'footage with a clear mover (a skate trick, a dance, a spin, a hand wave, a camera pan) needs a motion-trail hit; repeat + every ride the beat',
    avoidWhen:
      'static or talking-head shots (a trail needs motion to show; still pixels do not change); text-heavy frames; calm or elegant pieces; stacking it with a camera shake on the same beat',
    vary: 'frames and decay set how long and how dense the trail is; mode picks a smooth smear or separated ghosts; intensity scales the older frames (0 draws nothing); duration sets how long a pass lasts; repeat + every pulse it on the beat; target a layer or a rectangle to trail only part of the frame.',
    reduced: 'absent (a trail of past frames reads as motion; reduced motion drops it)',
  },
} satisfies FxDoc<(typeof echo)['params']>;
