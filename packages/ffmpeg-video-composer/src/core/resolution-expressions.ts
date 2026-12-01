// Pixel literals inside the expressions of authored positions and sizes ("h-150", "(640-text_w)/2",
// "640+10*t"): which literal is a pixel, and which only a ratio, a rate or a call argument.

import { scaleNumber } from './resolution-pixel-math';

// Identifiers an expression may use and still be a pure frame/text-size computation, with no time in it.
const FRAME_NAMES = new Set(
  'w h W H iw ih ow oh tw th text_w text_h main_w main_h overlay_w overlay_h x y a ascent descent line_h max_glyph_a'.split(
    ' '
  )
);
const LITERAL = /(?<![\w.])\d+(?:\.\d+)?(?![\w.])/g;

// Whether the literal at `offset` of `text` is a divisor, a multiplier or an argument of a call, which stay.
function staysAsWritten(text: string, offset: number, digits: string): boolean {
  const before = text.slice(0, offset).trimEnd();
  const next = text.slice(offset + digits.length).trimStart()[0];
  const previous = before.at(-1);
  const afterCall = previous === '(' && /[\w)]$/.test(before.slice(0, -1).trimEnd());

  if (afterCall || (previous !== undefined && '*/,'.includes(previous))) return true;

  // A dividend ("1280/2") is a size; a small one ("1/2*w") is a ratio.
  return next === '*' || next === ',' || (next === '/' && Number(digits) < 10);
}

// Pixel literals in a frame expression: "h-150", "(640-text_w)/2", "640 + (640-text_w)/2". Anything that
// mentions time (or any name outside the frame's own) is left whole, except a position (an x or a y) of the one
// linear shape: "640+10*t", "1280-t*30", "100+540+10*t": absolute anchors added to rates of `t`. Its first
// anchor is the absolute position: it takes the centring offset as a plain number does, and every anchor
// scales; a rate (`10*t`, px per second) is a multiplier and stays as written. Anything else that reads `t`
// ("h-(t-0.5)*200", "if(gt(t,2),640,100)") is left whole: its numbers are times as much as pixels.
export interface Anchor {
  /** The centring offset the anchor of a frame-free position expression moves by. */
  shift: number;
}

const TIME_NAME = 't';
const NUMBER = String.raw`\d+(?:\.\d+)?`;
const TERM = String.raw`(?:${NUMBER}(?:\s*\*\s*t)?|t(?:\s*\*\s*${NUMBER})?)`;
const LINEAR_TIME = new RegExp(String.raw`^\s*${TERM}(?:\s*[+-]\s*${TERM})*\s*$`);

// The first literal added at the top of the expression ("640" in "640+10*t", "10*t+640"): the position it starts from.
function anchorOffset(text: string): number | undefined {
  for (const match of text.matchAll(LITERAL)) {
    const offset = match.index;
    const before = text.slice(0, offset).trimEnd().at(-1);
    const next = text
      .slice(offset + match[0].length)
      .trimStart()
      .at(0);

    if (staysAsWritten(text, offset, match[0])) continue;

    if ((before === undefined || before === '+' || before === '(') && (next === undefined || '+-)'.includes(next))) {
      return offset;
    }
  }

  return undefined;
}

export function scaleExpression(text: string, factor: number, anchor?: Anchor): string {
  const names = text.match(/[A-Za-z_]\w*/g) ?? [];
  const timed = anchor !== undefined;

  if (timed && !LINEAR_TIME.test(text)) return text;

  if (names.some((name) => !FRAME_NAMES.has(name) && !(timed && name === TIME_NAME))) return text;

  const absolute =
    timed && anchor.shift !== 0 && names.every((name) => name === TIME_NAME) ? anchorOffset(text) : undefined;

  return text.replace(LITERAL, (digits: string, offset: number) => {
    if (staysAsWritten(text, offset, digits)) return digits;

    if (offset !== absolute) return String(scaleNumber(Number(digits), factor));

    const moved = Number(digits) * factor + (anchor?.shift ?? 0);

    return String(Number.isInteger(Number(digits)) ? Math.round(moved) : Math.round(moved * 100) / 100);
  });
}
