// The prose of the grade, look, motion effect, background layer and framing guide (effects-visual.schemas.ts).
// Attached by describeSchemaDocs() (schema-docs.ts), keyed by schema then path.
import { LUT_LOOK_PRESETS } from './effects-visual.schemas';
import { RETRO_LOOK_PRESETS } from './retro-look.schemas';

export const VISUAL_DOCS: Record<string, Record<string, string>> = {
  BackgroundLayerSchema: {
    '': 'A single composited background layer drawn onto the color_background section.',
    color: 'Solid fill colour as a CSS hex string or FFmpeg colour name (e.g. "#FF0000").',
    opacity: 'Layer opacity, 0..1 (default 1).',
    x: 'Horizontal offset of the layer in output pixels or FFmpeg expression (default 0).',
    y: 'Vertical offset of the layer in output pixels or FFmpeg expression (default 0).',
    w: 'Layer width in output pixels or FFmpeg expression (default: full output width).',
    h: 'Layer height in output pixels or FFmpeg expression (default: full output height).',
    gradient: 'Gradient drawn across the layer; overrides the solid color field.',
    'gradient.from': 'Start colour of the gradient as a CSS hex string or FFmpeg colour name.',
    'gradient.to': 'End colour of the gradient as a CSS hex string or FFmpeg colour name.',
    'gradient.direction': 'Direction of the gradient sweep (default: vertical); only meaningful for the linear shape.',
    'gradient.angle':
      'Free angle of the linear sweep in degrees, CSS convention: 0 = bottom→top, 90 = left→right, 180 ' +
      '= top→bottom, 270 = right→left. Overrides direction when set; only meaningful for the linear ' +
      'shape.',
    'gradient.shape':
      'Geometry of the gradient (default: linear): radial fills outward from the centre, circular ' +
      'sweeps angularly around it, spiral twists the angular sweep.',
    border:
      'Outline stroke drawn along the layer rectangle edge, over the fill — or alone when the layer has ' +
      'no fill colour. Ignored on gradient layers.',
    'border.color': 'Outline colour as a CSS hex string or FFmpeg colour name (e.g. "#FFFFFF").',
    'border.width': 'Outline thickness in output pixels.',
    reveal:
      'Animated entrance for the layer. Gradient layers fade/slide in via the overlay motion machinery; ' +
      'solid (drawbox) layers cannot animate alpha, so they appear at the reveal delay via a timeline ' +
      'gate.',
  },
  FramingGuideSchema: {
    '': 'Camera framing guide shown in the recording UI; never rendered into the video.',
    type: 'Visual style of the framing guide overlay; only "silhouette" is supported.',
    position: 'Horizontal position of the silhouette within the recording viewfinder.',
    opacity: 'Opacity of the framing guide overlay, 0..1 (default 0.45).',
    style: 'Silhouette rendering style: a filled "bust" (default) or a stroked "outline".',
  },
  GradeLutSchema: {
    '': 'A user-supplied 3D .cube LUT applied first in the grade (before eq/colour balance/curves).',
    url: 'URL or assets-relative path of a 3D .cube LUT (e.g. a camera Log-to-Rec.709 conversion).',
    'strength#1': 'How much of the LUT to apply, 0..1 (default 1): 0 = untouched footage, 1 = the full grade.',
  },
  GradeSchema: {
    '': 'Colour-grade settings applied to the section video via FFmpeg eq/curves filters.',
    brightness: 'Brightness offset, -1..1 (default 0).',
    contrast: 'Contrast multiplier, 0..2 (default 1).',
    saturation: 'Saturation multiplier, 0..3 (default 1).',
    gamma: 'Gamma correction exponent, 0.1..3 (default 1).',
    hue: 'Hue rotation in degrees, -180..180 (default 0).',
    colorBalance: 'Per-range colour balance correction.',
    'colorBalance.shadows': 'RGB adjustment applied to shadow tones.',
    'colorBalance.shadows#1': 'Per-channel RGB adjustment for a tonal range.',
    'colorBalance.shadows.r': 'Red channel adjustment, -1..1.',
    'colorBalance.shadows.g': 'Green channel adjustment, -1..1.',
    'colorBalance.shadows.b': 'Blue channel adjustment, -1..1.',
    'colorBalance.midtones': 'RGB adjustment applied to midtone tones.',
    'colorBalance.highlights': 'RGB adjustment applied to highlight tones.',
    blur: 'Gaussian blur radius in pixels, 0..20 (default 0).',
    grain: 'Film-grain strength, 0..1 (default 0; lowered to the FFmpeg noise filter).',
    temperature:
      'White balance, -1 (cool) to 1 (warm), default 0: warm lifts red and lowers blue, cool does the opposite ' +
      '(lowered to one colorchannelmixer of channel gains: black stays black, luma of neutrals kept; 0 emits nothing).',
    tint:
      'White balance tint, -1 (green) to 1 (magenta), default 0: magenta lowers green and lifts red and blue ' +
      '(lowered to the same colorchannelmixer as temperature: black stays black, luma of neutrals kept; 0 emits nothing).',
    denoise:
      'Noise reduction for grainy low-light footage, 0..1 (default 0; lowered to atadenoise, a temporal ' +
      'denoiser, then edge-preserving bilateral passes on luma and chroma, before every other grade ' +
      'step). Needs atadenoise and bilateral: a build without one skips that pass with a warning.',
    sharpen:
      'Sharpening for soft footage, 0..1 (default 0; lowered to unsharp on luma only, after denoise and ' +
      'the colour steps). Needs unsharp: a build without it skips it with a warning.',
    curvesPreset: 'FFmpeg curves preset applied on top of other grade settings (e.g. "vintage").',
    lut: 'User .cube LUT { url, strength? } applied before the other grade settings (single lut3d, every backend).',
  },
  LookSchema: {
    '':
      'Named colour-grade preset: a preset string, { preset, strength } to dial a LUT look down (e.g. { ' +
      '"preset": "teal-orange", "strength": 0.6 }), or { preset, strength, options } to tune a retro ' +
      'look (e.g. { "preset": "vhs", "options": { "tracking": "rare", "bleed": 2 } }).',
    '1.0.preset': 'Look preset name (same values as the string form).',
    '1.0.strength':
      'Grade strength 0..1 (default 1), blended into the generated LUT; only for the LUT looks ' +
      `(${LUT_LOOK_PRESETS.join(', ')}) and the retro looks (${RETRO_LOOK_PRESETS.join(', ')}).`,
    '1.1.preset': 'Look preset name (same values as the string form).',
    '1.2.preset': 'Look preset name (same values as the string form).',
    '1.3.preset': 'Look preset name (same values as the string form).',
  },
  MotionEffectSchema: {
    '': 'Motion or geometric effect applied to the section video.',
    '0.type': 'Slow zoom-and-pan (Ken Burns) effect on the section video.',
    '0.direction': 'Direction of the Ken Burns pan or zoom (default: in).',
    '0.intensity': 'Zoom scale factor at the end of the effect, 1.01..2 (default 1.15).',
    '1.type': 'Rotates the video frame by a fixed angle.',
    '1.angle': 'Rotation angle in degrees; positive values rotate clockwise.',
    '2.type': 'Crops the video frame to the specified rectangle.',
    '2.w': 'Crop width in pixels or as an FFmpeg expression.',
    '2.h': 'Crop height in pixels or as an FFmpeg expression.',
    '2.x': 'Crop x offset in pixels or FFmpeg expression (default (iw-ow)/2).',
    '2.y': 'Crop y offset in pixels or FFmpeg expression (default (ih-oh)/2).',
    '3.type': 'Flips the video frame along the specified axis.',
    '3.axis': 'Axis of the flip: "horizontal" mirrors left-right, "vertical" mirrors top-bottom.',
    '4.type': 'Handheld camera shake: the frame jitters via a crop window that wanders over time.',
    '4.intensity': 'Maximum jitter amplitude in pixels, 1..20 (default 6).',
    '4.frequency': 'Wobble speed in Hz, 0.5..8 (default 2).',
    '5.type': 'Rhythmic zoom pulse in and out around the frame centre.',
    '5.intensity': 'Peak zoom of each pulse, 1.01..1.3 (default 1.08).',
    '5.frequency': 'Pulses per second, 0.25..4 (default 1).',
  },
};
