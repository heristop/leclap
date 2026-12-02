import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/presentation/components/ui/button';
import { buttonVariants as pureButtonVariants } from '@/presentation/components/ui/variants';
import { contrastOnWhite, gradientStop, oklchToLinearSrgb, parseOklch } from './color-contrast';

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const token = (name: string) => {
  const value = css.match(new RegExp(`--${name}:\\s*(oklch\\([^)]*\\))`))?.[1];

  if (!value) throw new Error(`no token --${name}`);

  return oklchToLinearSrgb(parseOklch(value));
};

describe('white on a colour', () => {
  it('measures the brand lavender at the 3.2:1 the review found', () => {
    expect(contrastOnWhite(token('color-brand-500'))).toBeCloseTo(3.22, 1);
  });

  it('measures pure white against itself at 1:1 and black at 21:1', () => {
    expect(contrastOnWhite([1, 1, 1])).toBeCloseTo(1, 6);
    expect(contrastOnWhite([0, 0, 0])).toBeCloseTo(21, 6);
  });
});

// The primary button keeps its white label, like every other button, and its gradient takes deeper steps of the
// same lavender and rose ramps so white reads at 4.5:1 or more all the way across (CSS interpolates a
// linear-gradient in gamma-encoded sRGB, so the middle is checked the way the browser paints it).
describe('the primary button gradient', () => {
  const utility = css.match(/@utility brand-gradient-button \{([^}]*)\}/)?.[1] ?? '';
  const stops = [...utility.matchAll(/var\(--([a-z0-9-]+)\)/g)].map(([, name]) => token(name));

  it('runs between two tokens of the brand ramps', () => {
    expect(utility).toMatch(/var\(--color-brand-\d+\)/);
    expect(utility).toMatch(/var\(--color-secondary-\d+\)/);
    expect(stops).toHaveLength(2);
  });

  it('carries a white label at 4.5:1 or more at both ends and everywhere between', () => {
    const [from, to] = stops;

    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      expect(contrastOnWhite(gradientStop(from, to, t)), `at ${t}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('is what the primary button paints, under a white label', () => {
    for (const classes of [cn(buttonVariants({ variant: 'primary' })), pureButtonVariants({ variant: 'primary' })]) {
      expect(classes).toContain('brand-gradient-button');
      expect(classes).toContain('text-white');
      expect(classes).not.toMatch(/(^|\s)brand-gradient(\s|$)/);
    }
  });
});
