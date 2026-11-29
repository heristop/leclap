import { afterEach, describe, it, expect } from 'vitest';
import { resolutionFactor, resolutionScale, resolveBuildScale, setResolutionPlatform } from '@/core/resolution';
import { resolveBuildVideoConfig } from '@/director/prepare-build';
import { TemplateValidator } from '@/services/TemplateValidator';

afterEach(() => setResolutionPlatform('node'));

const GRID: Array<[string, string | undefined, string]> = [
  ['landscape', undefined, '1280:720'],
  ['landscape', '720p', '1280:720'],
  ['landscape', '1080p', '1920:1080'],
  ['portrait', undefined, '720:1280'],
  ['portrait', '720p', '720:1280'],
  ['portrait', '1080p', '1080:1920'],
  ['square', undefined, '1080:1080'],
  ['square', '720p', '720:720'],
  ['square', '1080p', '1080:1080'],
];

describe('resolutionScale', () => {
  it.each(GRID)('%s at %s renders %s', (orientation, resolution, expected) => {
    expect(resolutionScale(orientation, resolution)).toBe(expected);
  });

  it('treats an unknown or missing orientation as landscape', () => {
    expect(resolutionScale(undefined, '1080p')).toBe('1920:1080');
  });
});

describe('resolutionFactor', () => {
  it('is 1 whenever the frame is the one the template was authored for', () => {
    expect(resolutionFactor('landscape', undefined)).toBe(1);
    expect(resolutionFactor('portrait', '720p')).toBe(1);
    expect(resolutionFactor('square', undefined)).toBe(1);
  });

  it('scales authored pixels by the short side over the authoring short side', () => {
    expect(resolutionFactor('landscape', '1080p')).toBe(1.5);
    expect(resolutionFactor('portrait', '1080p')).toBe(1.5);
    expect(resolutionFactor('square', '720p')).toBeCloseTo(2 / 3);
  });
});

describe('resolveBuildVideoConfig resolution', () => {
  const base = { scale: '1280:720', setsar: '1/1' };

  it('leaves an omitted resolution byte-identical to the orientation presets', () => {
    expect(resolveBuildVideoConfig(base, { global: {} })).toEqual(base);
    expect(resolveBuildVideoConfig(base, { global: { orientation: 'portrait' } })?.scale).toBe('720:1280');
    expect(resolveBuildVideoConfig(base, { global: { orientation: 'square' } })?.scale).toBe('1080:1080');
  });

  it('sets the frame from the resolution', () => {
    expect(resolveBuildVideoConfig(base, { global: { resolution: '1080p' } })?.scale).toBe('1920:1080');
    expect(resolveBuildVideoConfig(base, { global: { orientation: 'portrait', resolution: '1080p' } })?.scale).toBe(
      '1080:1920'
    );
    expect(resolveBuildVideoConfig(base, { global: { orientation: 'square', resolution: '720p' } })?.scale).toBe(
      '720:720'
    );
  });

  it('lets an explicit host scale win over the descriptor resolution', () => {
    expect(resolveBuildVideoConfig(base, { global: { resolution: '1080p' } }, '1600:900')?.scale).toBe('1280:720');
  });

  it('refuses 4k with resolution_unsupported where the platform cannot render it', () => {
    setResolutionPlatform('browser');
    expect(() => resolveBuildVideoConfig(base, { global: { resolution: '4k' } })).toThrow(/resolution_unsupported/);
  });
});

describe('resolveBuildScale factor', () => {
  it('is 1 when the host forces its own scale', () => {
    expect(resolveBuildScale('landscape', '1080p', '1600:900').factor).toBe(1);
    expect(resolveBuildScale('landscape', '1080p', undefined).factor).toBe(1.5);
  });
});

describe('global.resolution validation', () => {
  const template = (resolution: unknown) => ({
    global: { resolution },
    sections: [{ name: 'a', type: 'video', duration: 2, options: {}, filters: [] }],
  });

  it('accepts 720p and 1080p', () => {
    for (const resolution of ['720p', '1080p']) {
      const result = new TemplateValidator().validateTemplate(template(resolution));

      expect((result.errors ?? []).map((error) => error.code)).not.toContain('resolution_unsupported');
      expect(JSON.stringify(result.errors ?? [])).not.toContain('resolution');
    }
  });

  it('rejects 4k with resolution_unsupported where the platform cannot render it', () => {
    setResolutionPlatform('browser');
    const result = new TemplateValidator().validateTemplate(template('4k'));

    expect(result.success).toBe(false);
    expect(result.errors?.map((error) => error.code)).toContain('resolution_unsupported');
  });

  it('rejects an unknown value through the schema', () => {
    expect(new TemplateValidator().validateTemplate(template('8k')).success).toBe(false);
  });
});
