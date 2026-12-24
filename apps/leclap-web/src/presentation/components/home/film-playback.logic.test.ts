import { describe, expect, it } from 'vitest';
import { awaitsVisitor, filmPlayback, type FilmPlaybackState, pressTurnsSoundOn } from './film-playback.logic';

const playing: FilmPlaybackState = {
  inView: true,
  held: false,
  suspended: false,
  reduced: false,
  requested: true,
  hidden: false,
};

describe('filmPlayback', () => {
  it('plays a requested film on screen', () => {
    expect(filmPlayback(playing)).toBe('play');
  });

  it('pauses a film the page set aside, so a closing dialog never keeps talking', () => {
    expect(filmPlayback({ ...playing, suspended: true })).toBe('pause');
  });

  it('pauses off screen and once held', () => {
    expect(filmPlayback({ ...playing, inView: false })).toBe('pause');
    expect(filmPlayback({ ...playing, held: true })).toBe('pause');
  });

  it('never starts by itself under reduced motion or in a background tab', () => {
    expect(filmPlayback({ ...playing, reduced: true, requested: false })).toBe('rest');
    expect(filmPlayback({ ...playing, reduced: true })).toBe('play');
    expect(filmPlayback({ ...playing, hidden: true })).toBe('rest');
  });
});

describe('awaitsVisitor', () => {
  it('waits while the visitor holds the film', () => {
    expect(awaitsVisitor({ held: true, reduced: false, requested: false })).toBe(true);
  });

  it('waits under reduced motion, where the film never starts by itself', () => {
    expect(awaitsVisitor({ held: false, reduced: true, requested: false })).toBe(true);
  });

  it('does not wait for a film the visitor asked for, nor for one that plays on view', () => {
    expect(awaitsVisitor({ held: false, reduced: true, requested: true })).toBe(false);
    expect(awaitsVisitor({ held: false, reduced: false, requested: false })).toBe(false);
  });
});

describe('pressTurnsSoundOn', () => {
  it('plays a film about its sound aloud on the first press, and leaves a later mute alone', () => {
    expect(pressTurnsSoundOn({ audible: true, muted: true, heard: false })).toBe(true);
    expect(pressTurnsSoundOn({ audible: true, muted: true, heard: true })).toBe(false);
  });

  it('leaves every other film on the page’s sound', () => {
    expect(pressTurnsSoundOn({ audible: false, muted: true, heard: false })).toBe(false);
    expect(pressTurnsSoundOn({ audible: true, muted: false, heard: false })).toBe(false);
  });
});
