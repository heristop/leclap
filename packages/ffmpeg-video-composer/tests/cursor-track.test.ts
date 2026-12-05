import { describe, expect, it } from 'vitest';
import { CURSOR_MAX_EVENTS, parseCursorTrack } from '@/core/cursor/cursor-track';
import { TemplateValidator } from '@/services/TemplateValidator';

// The pointer track a capture script writes (examples/evidence-ci/capture-cursor.mjs): versioned, in capture pixels,
// seconds from the start of the capture.

const move = (t: number, x = 10, y = 10) => ({ t, x, y, type: 'move' });

function track(events: unknown[], extra: Record<string, unknown> = {}) {
  return { version: 1, size: [1024, 768], events, ...extra };
}

function problem(value: unknown): string {
  const parsed = parseCursorTrack(value);

  return 'problem' in parsed ? parsed.problem : '';
}

describe('cursor track', () => {
  it('reads a track with moves and a click', () => {
    const value = track([move(0.4, 512, 600), move(1.1, 812, 92), { t: 1.25, x: 812, y: 92, type: 'down' }]);
    const parsed = parseCursorTrack({ ...value, events: [...value.events, { t: 1.33, x: 812, y: 92, type: 'up' }] });

    expect(parsed).toEqual({
      track: {
        version: 1,
        size: [1024, 768],
        events: [
          move(0.4, 512, 600),
          move(1.1, 812, 92),
          { t: 1.25, x: 812, y: 92, type: 'down' },
          { t: 1.33, x: 812, y: 92, type: 'up' },
        ],
      },
    });
  });

  it('refuses what is not a track, naming why', () => {
    expect(problem('nope')).toMatch(/object/);
    expect(problem(track([], { version: 2 }))).toMatch(/version/);
    expect(problem(track([], { size: [0, 768] }))).toMatch(/size/);
    expect(problem(track([{ t: 1, x: 1, y: 1, type: 'drag' }]))).toMatch(/events\[0\]/);
    expect(problem(track([move(-1)]))).toMatch(/events\[0\]/);
    expect(problem(track([move(Number.NaN)]))).toMatch(/events\[0\]/);
  });

  it('refuses events that go back in time', () => {
    expect(problem(track([move(1), move(0.5)]))).toMatch(/events\[1\].*before/);
  });

  it('refuses a press that is not released, or a release with no press', () => {
    expect(problem(track([{ t: 1, x: 1, y: 1, type: 'up' }]))).toMatch(/events\[0\].*up/);
    expect(
      problem(
        track([
          { t: 1, x: 1, y: 1, type: 'down' },
          { t: 2, x: 1, y: 1, type: 'down' },
        ])
      )
    ).toMatch(/events\[1\].*down/);
    expect(problem(track([{ t: 1, x: 1, y: 1, type: 'down' }]))).toMatch(/never released/);
  });

  it(`refuses more than ${CURSOR_MAX_EVENTS} events`, () => {
    const events = Array.from({ length: CURSOR_MAX_EVENTS + 1 }, (_, i) => move(i / 100));

    expect(problem(track(events))).toMatch(String(CURSOR_MAX_EVENTS));
  });

  it('reports a malformed inline track under its own code at template validation', () => {
    const template = {
      global: { orientation: 'landscape' },
      sections: [
        {
          name: 's',
          type: 'color_background',
          options: { backgroundColor: '#000000', duration: 2 },
          layout: {
            type: 'walkthrough',
            source: 'a.mp4',
            cursor: { track: track([{ t: 1, x: 1, y: 1, type: 'down' }]) },
          },
        },
      ],
    };
    const result = new TemplateValidator().validateTemplate(template);

    expect(result.errors).toEqual([
      expect.objectContaining({
        path: 'sections.0.layout.cursor.track',
        code: 'cursor_track_unreadable',
        message: 'the last down is never released',
      }),
    ]);
  });

  it('refuses an event past a day of capture: a time that large only overflows the expressions', () => {
    expect(problem(track([move(0.1), move(1e308)]))).toMatch(/events\[1\]\.t/);
    expect(problem(track([move(0.1), move(86_400)]))).toBe('');
  });

  it('reads the optional page cursor kind of an event, from a bounded set', () => {
    const track = (kind: unknown) => ({
      version: 1,
      size: [100, 100],
      events: [{ t: 0, x: 1, y: 1, type: 'move', kind }],
    });

    for (const kind of ['arrow', 'hand', 'ibeam']) expect(parseCursorTrack(track(kind))).toHaveProperty('track');

    expect(parseCursorTrack(track('wait'))).toHaveProperty('problem');
  });
});
