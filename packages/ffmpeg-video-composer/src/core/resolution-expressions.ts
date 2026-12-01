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
// mentions time (or any name outside the frame's own) is left whole.
export function scaleExpression(text: string, factor: number): string {
  const names = text.match(/[A-Za-z_]\w*/g) ?? [];

  if (names.some((name) => !FRAME_NAMES.has(name))) return text;

  return text.replace(LITERAL, (digits: string, offset: number) =>
    staysAsWritten(text, offset, digits) ? digits : String(scaleNumber(Number(digits), factor))
  );
}

// A position (an x or a y) that is a line of time: absolute anchors plus rates of `t`, "640+10*t", "-200+300*t",
// "1280-t*30", "-10*t+640". Each term is a signed number (an anchor, px) or a number times `t` (a rate, px per
// second; a bare `t` is 1). The first anchor is the absolute position: it moves like a plain number (scaled, plus
// the centring offset; a bare 0 only when the node has a pixel size); the other anchors scale; every rate scales
// by the same factor (no offset), so the motion covers the same share of the frame at any size. Anything else that
// reads `t` ("h-(t-0.5)*200", "if(gt(t,2),640,100)", "t/2", "t*t", "1e3+t", parentheses) is left whole: its
// numbers are times as much as pixels.
const NUMBER = String.raw`\d+(?:\.\d+)?`;
const TERM = String.raw`(?:${NUMBER}(?:\s*\*\s*t)?|t(?:\s*\*\s*${NUMBER})?)`;
const LINE = new RegExp(String.raw`^\s*[+-]?\s*${TERM}(?:\s*[+-]\s*${TERM})*\s*$`);
const TOKEN = new RegExp(String.raw`([+-]?)\s*(?:(${NUMBER})\s*\*\s*(t)|(t)\s*\*\s*(${NUMBER})|(t)|(${NUMBER}))`, 'g');

interface Term {
  sign: 1 | -1;
  /** Anchor: the px; rate: the px per second (1 for a bare `t`). */
  value: number;
  rate?: 'n*t' | 't*n' | 't';
}

function termOf(match: RegExpMatchArray): Term {
  const [, sign, nt, , tn, tnNumber, bare, anchor] = match;
  const base = { sign: sign === '-' ? (-1 as const) : (1 as const) };

  if (nt) return { ...base, value: Number(nt), rate: 'n*t' };

  if (tn) return { ...base, value: Number(tnNumber), rate: 't*n' };

  if (bare) return { ...base, value: 1, rate: 't' };

  return { ...base, value: Number(anchor) };
}

function termsOf(text: string): Term[] {
  return [...text.matchAll(TOKEN)].map(termOf);
}

function hundredths(value: number): number {
  return Math.round(value * 100) / 100;
}

function body(term: Term, magnitude: number): string {
  if (term.rate === undefined) return String(magnitude);

  if (term.rate === 't*n') return `t*${magnitude}`;

  return term.rate === 't' && magnitude === 1 ? 't' : `${magnitude}*t`;
}

function written(term: Term, signed: number, first: boolean): string {
  const text = body(term, Math.abs(signed));

  if (signed < 0) return `-${text}`;

  return first ? text : `+${text}`;
}

/** The line of time at `text` moved by `factor` and the centring `shift`, or undefined when it is not one. */
export function scaleTimeline(text: string, factor: number, shift: number, zeroIsPixel: boolean): string | undefined {
  if (!LINE.test(text)) return undefined;

  const terms = termsOf(text);
  const lead = terms.findIndex((term) => term.rate === undefined);

  return terms
    .map((term, index) => {
      const signed = term.sign * term.value;

      if (term.rate !== undefined) {
        return written(term, term.sign * hundredths(term.value * factor), index === 0);
      }

      const pixels = term.value === 0 ? zeroIsPixel : term.value >= 1;

      if (!pixels) return written(term, signed, index === 0);

      const moved = signed * factor + (index === lead ? shift : 0);
      const rounded = Number.isInteger(term.value) ? Math.round(moved) : hundredths(moved);

      return written(term, rounded, index === 0);
    })
    .join('');
}
