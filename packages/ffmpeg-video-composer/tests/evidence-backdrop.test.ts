import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import '@/schemas/project-file.schemas';
import { XFADE_TRANSITIONS } from '@/schemas/effects.schemas';
import { STILL_TRANSITIONS } from '@/schemas/evidence-backdrop-rules';
import { backdropContrast, evidenceBackdrop } from '@/services/evidence-backdrop';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;

const template = (theme?: object) => ({
  global: {
    theme: { colors: { bg: '#121212', fg: '#ffffff', muted: '#aaaaaa' } },
    scopes: { evidence: { project: 'evidence', defaults: { theme: { backdrop: null, ...theme } } } },
  },
  sections: [],
});

function picture(...pixels: Array<[count: number, grey: number]>) {
  return { data: Uint8Array.from(pixels.flatMap(([count, grey]) => Array<number>(count * 3).fill(grey))) };
}

describe('the backdrop of an evidence video', () => {
  it('is null unless the house style sets one', () => {
    expect(evidenceBackdrop(template())).toBeNull();
    expect(evidenceBackdrop({ sections: [] })).toBeNull();
  });

  it('comes from the project file, with the text colours of the theme or of the block', () => {
    const project = { evidence: { theme: { backdrop: 'pictures/dusk.png', inkSubtle: '#cccccc' } } };

    expect(evidenceBackdrop(template(), { project })).toEqual({
      file: 'pictures/dusk.png',
      inks: { ink: '#ffffff', inkSubtle: '#cccccc' },
    });
  });

  it('names the text colour that does not read on the worst part of the picture', () => {
    const backdrop = { file: 'a.png', inks: { ink: '#ffffff', inkSubtle: '#777777' } };

    expect(backdropContrast({ ...backdrop, inks: { ink: '#ffffff' } }, picture([100, 20]))).toEqual([]);
    expect(backdropContrast(backdrop, picture([100, 20])).map(({ path }) => path)).toEqual([
      'evidence.theme.inkSubtle',
    ]);

    const [glare] = backdropContrast({ ...backdrop, inks: { ink: '#ffffff' } }, picture([90, 20], [10, 240]));

    expect(glare).toMatchObject({ path: 'evidence.theme.ink', code: 'evidence_backdrop_contrast' });
    expect(glare.message).toContain('4.5:1');
    // A few bright pixels, a star or a grain, are not where a word is lost.
    expect(backdropContrast({ ...backdrop, inks: { ink: '#ffffff' } }, picture([98, 20], [2, 240]))).toEqual([]);
  });
});

// Two copies of one picture on each side of a transition, compared with the picture itself.
function drift(transition: string): number {
  // Some FFmpeg releases drop the frame rate on `setpts`, and xfade needs one: `fps` states it again.
  const still = 'testsrc2=s=160x90:r=10:d=1,trim=end_frame=1,loop=loop=19:size=1,setpts=N/10/TB,fps=10,format=gbrp';
  const out = execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-filter_complex',
      `${still},split=3[a][b][c];[a]trim=duration=1[a1];[b]trim=duration=1,settb=1/10[b1];[a1]settb=1/10[a2];` +
        `[a2][b1]xfade=transition=${transition}:duration=0.6:offset=0.2,trim=duration=0.9,settb=1/10[x];` +
        `[c]trim=duration=0.9,settb=1/10[r];[x][r]blend=all_mode=difference:shortest=1`,
      '-f',
      'rawvideo',
      '-',
    ],
    { maxBuffer: 64 * 1024 * 1024 }
  );

  return out.reduce((most, value) => Math.max(most, value), 0);
}

describe('a picture shared by two sections', () => {
  // The wind family came after the FFmpeg the tests bundle: measured the same way on 8.1.
  const still = XFADE_TRANSITIONS.filter((name) => STILL_TRANSITIONS.includes(name) && !name.endsWith('wind'));

  it.each(still)('stays still through %s', (name) => {
    expect(drift(name)).toBeLessThanOrEqual(3);
  });

  it.each(['fadeblack', 'fadegrays', 'slideleft', 'zoomin', 'pixelize', 'hblur', 'circlecrop'])(
    'does not through %s',
    (name) => {
      expect(STILL_TRANSITIONS).not.toContain(name);
      expect(drift(name)).toBeGreaterThan(3);
    }
  );
});
