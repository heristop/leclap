// Where each part the template draws lands on the three renders, as fractions of the frame, so the stage's brackets
// sit on the right pixels at any size. Measured on the exact frames the stage rests on, at 1920 × 1080 with square
// pixels: the talk frame 120 (STILL_TIME) for the bars and the logo, frame 30 for the intro card, frame 168 for the
// outro card. The bars and the logo's plate on a 20 px grid over 2× crops, the cards as the box of everything off the
// card's ink below the corner logo (the centred logo, the title, its underline, the outro's show line):
//   name bar  x 85, y 55, 223 × 81 (run 1, "Mai Tran"); 280 × 82 (runs 2 and 3, "Sam Rivera")
//   role bar  x 127, y 159, 269 × 57 (run 1, "Doctor, Health Minute"); 249 × 57 (runs 2 and 3, "Host, Health Minute")
//   intro     x 708, y 332, 504 × 306 (the logo, "Health Minute" and its underline)
//   outro     x 762, y 332, 398 × 374 (run 1); x 758, y 332, 406 × 378 (runs 2 and 3)
//   logo      x 1577, y 62, 282 × 77 (the white plate of the corner watermark)
// The name bars sit at the top-left (lowerThird position "top"), clear of the subtitles at the bottom. The accent
// paints the name bar, so it is bracketed there. The bars' box holds both bars with a margin; it is the frame's
// press target for them.
import type { RegionName, RunNumber } from './determinism-stage.logic';

/** A box on the frame, as fractions of its width (x, w) and height (y, h). */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

const W = 1920;
const H = 1080;
const px = (x: number, y: number, w: number, h: number): Region => ({ x: x / W, y: y / H, w: w / W, h: h / H });

export const LOWER_THIRD: Region = px(0, 0, 520, 270);

/** The whole picture, held a little inside the frame's rounded corners. */
const PICTURE: Region = { x: 0.025, y: 0.045, w: 0.95, h: 0.91 };

const INTRO = px(708, 332, 504, 306);
const LOGO = px(1577, 62, 282, 77);

const regionsFor = (name: Region, role: Region, outro: Region): Record<RegionName, Region> => ({
  frame: PICTURE,
  name,
  role,
  accent: name,
  intro: INTRO,
  outro,
  logo: LOGO,
});

const HOST = regionsFor(px(85, 55, 280, 82), px(127, 159, 249, 57), px(758, 332, 406, 378));

export const REGIONS: Record<RunNumber, Record<RegionName, Region>> = {
  1: regionsFor(px(85, 55, 223, 81), px(127, 159, 269, 57), px(762, 332, 398, 374)),
  2: HOST,
  3: HOST,
};

/**
 * The speaker's face on each render's frame 89, forehead to chin, read off a 10 % grid over the frame: the doctor
 * sits right of centre, looking into the lens; the host is three-quarter, headphones on.
 */
export const FACES: Record<RunNumber, Region> = {
  1: { x: 0.64, y: 0.16, w: 0.12, h: 0.26 },
  2: { x: 0.47, y: 0.16, w: 0.19, h: 0.28 },
  3: { x: 0.47, y: 0.16, w: 0.19, h: 0.28 },
};

/** A push-in: how much the frame scales, and the point it scales from, as fractions of the frame. */
export interface Focus {
  zoom: number;
  x: number;
  y: number;
}

/** What a push-in keeps on screen, as fractions of the frame. */
export const visibleWindow = ({ zoom, x, y }: Focus): Region => {
  const kept = 1 / zoom;

  return { x: x * (1 - kept), y: y * (1 - kept), w: kept, h: kept };
};

const ZOOM = 1.3;
/** The window the push-in keeps: from just left of the bars and from the top, where they sit, so both renders keep
 * the bars and the face. */
const KEEP_FROM = { x: 0.02, y: 0 };

/** One push-in for every bar beat and every viewport: a little closer on the lower third, the face still in frame. */
export const FOCUS: Focus = {
  zoom: ZOOM,
  x: KEEP_FROM.x / (1 - 1 / ZOOM),
  y: KEEP_FROM.y / (1 - 1 / ZOOM),
};
