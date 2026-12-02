// WCAG contrast of white text on a #RRGGBB colour, 1 to 21: the relative luminance of the colour, decoded from
// gamma-encoded sRGB. Pure, so a colour token can be checked in a unit test.
const decode = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);

const luminance = (hex: string) => {
  const [r, g, b] = [0, 2, 4].map((at) => decode(parseInt(hex.slice(1 + at, 3 + at), 16) / 255));

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrastOnWhite = (hex: string): number => 1.05 / (luminance(hex) + 0.05);
