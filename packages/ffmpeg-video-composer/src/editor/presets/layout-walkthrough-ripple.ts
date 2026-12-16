import type { Filter, FilterGraphChain } from '../../core/types';
import type { PressWindow } from '../../core/cursor/cursor-path';
import { fmt } from '../../core/motion/hermite';
import { RING_MAX_SCALE, cursorSpriteLayout, cursorSpriteUrl, evenSize, type CursorSpriteSpec } from './cursor-sprite';
import type { CursorEnv } from './layout-cursor-env';

// The ripple of the walkthrough cursor: one fine ring per press, centred on the press point in pane pixels. It starts
// on the release, when the page reacts to the click, grows from RING_START of its radius with a quartic ease-out and
// fades as (1 - p)², drawn under the cursor sprite.

/** The ring's life, its starting share of the final radius, its radius per cursor height, its peak opacity. */
const RING_LIFE = 0.5;
const RING_START = 0.3;
const RING_RADIUS = 1.5;
const RING_PEAK = 0.7;
/** The ring sprite's design radius (cursor-sprite.ts `ring`), and its largest scale (the sprite's cap). */
const RING_DESIGN = 12;

export interface RippleLook {
  presses: readonly PressWindow[];
  /** The cursor height on the output (px): the ring's radius follows it. */
  height: number;
  /** The rim and the fill of the ring, 6-hex. */
  outline: string;
  color: string;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function ringLeg(press: PressWindow, index: number, side: number, env: CursorEnv): FilterGraphChain {
  const [P, fps] = [env.prefix, env.fps];
  const start = Math.max(0, press.up);
  const ramp = 3 / fps;
  // A quartic ease-out: the ring leaves fast and settles, as the fx ripple's release does, in a short expression.
  const grow = `1-pow(1-clip((t-${fmt(start)})/${fmt(RING_LIFE)},0,1),4)`;
  // Twice: the alpha falls as (1 - p)², not linearly.
  const fade: Filter = { type: 'fade', value: `t=out:st=${fmt(start + ramp)}:d=${fmt(RING_LIFE - ramp)}:alpha=1` };

  return {
    inputs: [`${P}rs${index}`],
    filters: [
      { type: 'trim', value: `start=0:end=${fmt(RING_LIFE)}` },
      { type: 'setpts', value: `PTS-STARTPTS+${fmt(start)}/TB` },
      { type: 'fade', value: `t=in:st=${fmt(start)}:d=${fmt(ramp)}:alpha=1` },
      fade,
      fade,
      {
        type: 'scale',
        value: `w='${evenSize(side, `${fmt(RING_START)}+${fmt(1 - RING_START)}*(${grow})`)}':h='ow':eval=frame`,
      },
    ],
    outputs: [`${P}rg${index}`],
  };
}

// A ring that is mid-expansion on the frame a hold freezes on would stay over the held picture: it is cut from that
// frame on. A ring that ended, or has not begun, is left whole.
function cutAtHold(press: PressWindow, env: CursorEnv): string {
  const at = env.freezeAt;
  const start = Math.max(0, press.up);

  if (at === undefined || at < start || at >= start + RING_LIFE) return '';

  return `:enable='lt(t,${fmt(at)})'`;
}

/** The chains that lay a ripple per press on `picture`, and the label they end on (`picture` when there is none). */
export function rippleChains(
  look: RippleLook,
  env: CursorEnv,
  picture: string
): { chains: FilterGraphChain[]; out: string } {
  const P = env.prefix;
  // The caller capped the presses (layout-walkthrough-cursor.ts MAX_PRESSES).
  const presses = look.presses;

  if (presses.length === 0) return { chains: [], out: picture };

  // The ring is drawn at its size up to the sprite's cap; past it (a cursor drawn on a supersampled or unfitted capture,
  // whose canvas height passes the clamp) the leg scales it up, and the zoom or the fit brings it back down.
  const wanted = (RING_RADIUS * look.height) / RING_DESIGN;
  const scale = Number(Math.min(RING_MAX_SCALE, wanted).toFixed(3));
  const spec: CursorSpriteSpec = { skin: 'ring', scale, color: look.color, outline: look.outline, shadow: false };
  const side = Math.round((cursorSpriteLayout(spec).w * wanted) / scale);
  const input = env.input(`${P}ring`, { url: cursorSpriteUrl(spec), still: true, hold: true });

  if (!input) return { chains: [], out: picture };

  const prep: FilterGraphChain = {
    inputs: [input],
    filters: [
      { type: 'format', value: 'rgba' },
      { type: 'fps', value: String(env.fps) },
      { type: 'colorchannelmixer', value: `aa=${fmt(RING_PEAK)}` },
      ...(presses.length > 1 ? [{ type: 'split', value: String(presses.length) }] : []),
    ],
    outputs: presses.map((_, i) => `${P}rs${i}`),
  };
  const overlays = presses.map((press, i): FilterGraphChain => ({
    inputs: [i === 0 ? picture : `${P}ro${i - 1}`, `${P}rg${i}`],
    filters: [
      {
        type: 'overlay',
        value: `x='floor(${fmt(round2(press.x))}-w/2+0.5)':y='floor(${fmt(round2(press.y))}-h/2+0.5)':eof_action=pass:format=yuv444${cutAtHold(press, env)}`,
      },
    ],
    outputs: [`${P}ro${i}`],
  }));

  return {
    chains: [prep, ...presses.map((press, i) => ringLeg(press, i, side, env)), ...overlays],
    out: `${P}ro${presses.length - 1}`,
  };
}
