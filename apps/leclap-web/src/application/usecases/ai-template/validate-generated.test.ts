import { describe, expect, it } from 'vitest';
import { validateGenerated } from './validate-generated';

// The builder validates through the core's TemplateValidator without ever loading the browser entry, so the
// platform that refuses 4K must come from the validator itself, not from an import side effect.
describe('validateGenerated', () => {
  it('refuses a 4k template with resolution_unsupported before the browser entry is loaded', () => {
    const result = validateGenerated({
      global: { resolution: '4k' },
      sections: [{ name: 'a', type: 'color_background', options: { duration: 2, backgroundColor: '#000000' } }],
    });

    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.issues.map((issue) => issue.code)).toContain('resolution_unsupported');
  });
});
