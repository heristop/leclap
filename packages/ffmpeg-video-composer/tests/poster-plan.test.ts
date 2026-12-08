import { describe, expect, it } from 'vitest';
import { expandSectionsSafe } from '@/core/expand-sections';
import type { TemplateDescriptor } from '@/core/types';
import { encodeArgs, footerValues, placed, posterTime } from '@/core/poster/poster-plan';

function section(name: string, duration: number, extra: Record<string, unknown> = {}) {
  return { name, type: 'color_background', options: { duration, backgroundColor: '#000000' }, ...extra };
}

function expanded(sections: unknown[], global: Record<string, unknown> = {}): TemplateDescriptor {
  const result = expandSectionsSafe({ global: { fps: 30, ...global }, sections });

  if (!result.ok) throw new Error(result.error.message);

  return result.data as TemplateDescriptor;
}

function comparison(hold: { at: number; for: number }) {
  return section('compare', 1, {
    layout: { type: 'comparison', panes: [{ source: '#112233' }, { source: '#223344' }], duration: 6, hold },
  });
}

describe('posterTime', () => {
  it('lands in the middle of the first comparison hold', () => {
    expect(posterTime(expanded([comparison({ at: 2, for: 2 })]))).toBeCloseTo(3, 5);
  });

  it('lands one second into the first walkthrough step', () => {
    const descriptor = expanded([section('walkthrough', 6, { cues: { walkthrough: 1 } })]);

    expect(posterTime(descriptor)).toBeCloseTo(2, 5);
  });

  it('falls back to the middle', () => {
    expect(posterTime(expanded([section('a', 10)]))).toBe(5);
  });

  it('reads global.poster.at', () => {
    expect(posterTime(expanded([section('a', 10)], { poster: { at: 1.5 } }))).toBe(1.5);
  });

  it('prefers an explicit time', () => {
    expect(posterTime(expanded([section('a', 10)], { poster: { at: 1.5 } }), 7)).toBe(7);
  });
});

describe('placed', () => {
  const info = { width: 1280, height: 720, duration: 10 };

  it('keeps a time that exists', () => {
    expect(placed(4, info, 30)).toEqual({ at: 4, warnings: [] });
  });

  it('clamps past the end with the Node warning', () => {
    expect(placed(999, info, 30)).toEqual({
      at: 9.966,
      warnings: ['poster time 999s is past the end of the video (10.00s): using the last frame'],
    });
  });
});

describe('encodeArgs', () => {
  it('converts to BT.601 at quality 88 without a footer', () => {
    const args = encodeArgs('in.mp4', 3, 'out.webp').join(' ');

    expect(args).toContain('scale=out_color_matrix=bt601:out_range=tv,format=yuv420p');
    expect(args).toContain('-quality 88');
    expect(args).toContain('-ss 3.000 -i in.mp4');
  });

  it('stacks the footer under the frame with pad and overlay', () => {
    const args = encodeArgs('in.mp4', 3, 'out.webp', { png: 'footer.png', height: 88 }).join(' ');

    expect(args).toContain('pad=w=iw:h=ih+88');
    expect(args).toContain('overlay=x=0:y=main_h-overlay_h');
  });
});

describe('footerValues', () => {
  it('prints the name, the clock, the size and the progress', () => {
    expect(footerValues('run.mp4', 2_500_000, { width: 1, height: 1, duration: 65 }, 13)).toEqual({
      name: 'run.mp4',
      duration: '1:05',
      megabytes: '2.5',
      progress: '0.200',
    });
  });
});
