import { contrastOnWhite } from './contrast';
import { colors } from './theme';
import { gradients } from './gradients';

// The gradient call to action keeps a white label, like the app's other buttons; its gradient takes the web's
// deeper lavender and rose steps (brand-700 → secondary-700) so white reads at 4.5:1 or more end to end. The
// middle is mixed in gamma-encoded sRGB, the way a linear gradient paints it.
const mix = (a: string, b: string) => {
  const channels = (hex: string) => [0, 2, 4].map((at) => parseInt(hex.slice(1 + at, 3 + at), 16));
  const [x, y] = [channels(a), channels(b)];

  return `#${x
    .map((value, index) =>
      Math.round((value + y[index]) / 2)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
};

describe('white on a colour', () => {
  it('measures white on white at 1:1 and on black at 21:1', () => {
    expect(contrastOnWhite('#FFFFFF')).toBeCloseTo(1, 6);
    expect(contrastOnWhite('#000000')).toBeCloseTo(21, 6);
  });

  it('measures the signature lavender under 4.5:1, which is why the button goes deeper', () => {
    expect(contrastOnWhite(colors.primary)).toBeLessThan(4.5);
  });
});

describe('the button gradient', () => {
  it('carries a white label at 4.5:1 or more at both ends and in the middle', () => {
    const [from, to] = gradients.button;

    for (const stop of [from, mix(from, to), to]) expect(contrastOnWhite(stop)).toBeGreaterThanOrEqual(4.5);
  });

  it('labels it white, like the other buttons', () => {
    expect(colors.onPrimary).toBe('#FFFFFF');
  });
});

describe('the confirm dialog buttons', () => {
  it('fill every confirm kind deep enough for a white label at 4.5:1 or more', () => {
    for (const fill of [colors.errorDeep, colors.successDeep, colors.warningDeep, colors.primaryDeep]) {
      expect(contrastOnWhite(fill)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('fills cancel with the secondary ink so its label is white too', () => {
    expect(contrastOnWhite(colors.textSecondary)).toBeGreaterThanOrEqual(4.5);
  });
});
