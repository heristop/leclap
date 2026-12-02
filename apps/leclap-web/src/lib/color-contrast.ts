// WCAG contrast for the design tokens, which are authored in OKLCH: OKLCH → OKLab → linear sRGB (Björn Ottosson's
// matrices, clipped to the sRGB gamut the screen shows), then relative luminance. Pure, so a token can be checked
// in a unit test without a browser.

/** A colour in linear-light sRGB, each channel 0..1. */
export type LinearRgb = readonly [number, number, number];

/** `oklch(L C H)` as the stylesheet writes it, L as a number or a percentage. */
export const parseOklch = (value: string): [number, number, number] => {
  const match = value.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/);

  if (!match) throw new Error(`not an oklch() colour: ${value}`);

  const [, l, percent, c, h] = match;

  return [Number(l) / (percent ? 100 : 1), Number(c), Number(h)];
};

const clip = (channel: number) => Math.min(1, Math.max(0, channel));

export const oklchToLinearSrgb = ([l, c, h]: readonly [number, number, number]): LinearRgb => {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const lms = [
    l + 0.3963377774 * a + 0.2158037573 * b,
    l - 0.1055613458 * a - 0.0638541728 * b,
    l - 0.0894841775 * a - 1.291485548 * b,
  ].map((value) => value ** 3);
  const [L, M, S] = lms as [number, number, number];

  return [
    clip(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    clip(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    clip(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
  ];
};

const encode = (channel: number) => (channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055);
const decode = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);

/** A point along a two-stop linear-gradient, mixed the way CSS paints it by default: in gamma-encoded sRGB. */
export const gradientStop = (from: LinearRgb, to: LinearRgb, t: number): LinearRgb => {
  const mix = (index: 0 | 1 | 2) => decode(encode(from[index]) * (1 - t) + encode(to[index]) * t);

  return [mix(0), mix(1), mix(2)];
};

const luminance = ([r, g, b]: LinearRgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The contrast ratio of white text on a colour, 1 to 21. */
export const contrastOnWhite = (colour: LinearRgb): number => 1.05 / (luminance(colour) + 0.05);
