// @vitest-environment node
// The switch's focus ring is the full brand colour (3:1 non-text contrast), not a faded one.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Switch } from './switch';

describe('Switch', () => {
  it('is a switch with a full-strength focus ring', () => {
    const html = renderToStaticMarkup(<Switch checked aria-label="Include" />);

    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toMatch(/focus-visible:ring-brand-500(?!\/)/);
  });
});
