import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import {
  CLICK_DEFAULT_VOLUME,
  MAX_CLICKS,
  MAX_CLICKS_PER_SECTION,
  clickGain,
  clickVolume,
} from '@/core/audio/cursor-click';
import { hasSfx, planSfx } from '@/editor/utils/sfx-plan';
import type { Section } from '@/core/types';
import { warnClicksCapped } from '@/editor/utils/sfx-stage';
import Project from '@/core/models/Project';

// Where the click of each cursor press lands on the joined video: the section's own clock shifted by the section's
// start, capped per section and in all, and never there without the key.

const section = (name: string, duration = 5): Section =>
  ({ name, type: 'color_background', options: { duration } }) as unknown as Section;

const infos = (durations: Record<string, number>, overlaps = false) => ({
  durations,
  transitions: Object.keys(durations)
    .slice(1)
    .map(() => ({ type: overlaps ? 'fade' : 'cut', duration: overlaps ? 0.5 : 0 })),
});

const press = (at: number, volume = CLICK_DEFAULT_VOLUME) => ({ at, volume });

describe('the click of a cursor press', () => {
  it('reads cursor.click.sound: off by default, a soft peak, or its own', () => {
    expect([undefined, false].map(clickVolume)).toEqual([null, null]);
    expect(clickVolume(true)).toBe(CLICK_DEFAULT_VOLUME);
    expect(clickVolume({})).toBe(CLICK_DEFAULT_VOLUME);
    expect(clickVolume({ volume: 0.2 })).toBe(0.2);
    expect(20 * Math.log10(CLICK_DEFAULT_VOLUME)).toBeCloseTo(-24, 0);
    expect(clickGain(0.5)).toBeGreaterThan(0.5);
  });

  it('lands each press at the section start plus its time, one generated sample for all', () => {
    const sections = [section('a', 4), section('b', 6)];
    const placed = planSfx(
      sections,
      { ...infos({ a: 4, b: 6 }), clicks: { b: { wlk_: [press(0.5), press(2)] } } },
      undefined
    );

    expect(placed.map((p) => p.start)).toEqual([4.5, 6]);
    expect(new Set(placed.map((p) => p.file)).size).toBe(1);
    expect(placed[0].sound).toBeDefined();
    expect(placed[0].volume).toBeCloseTo(clickGain(CLICK_DEFAULT_VOLUME), 4);
  });

  it('follows the crossfade overlap of the joined video', () => {
    const sections = [section('a', 4), section('b', 6)];
    const placed = planSfx(
      sections,
      { ...infos({ a: 4, b: 6 }, true), clicks: { b: { wlk_: [press(1)] } } },
      undefined
    );

    expect(placed[0].start).toBe(4.5);
  });

  it('keeps at most 24 presses a section, the earliest, over all of its cursors', () => {
    const many = Array.from({ length: 30 }, (_, i) => press(i * 0.1));
    const placed = planSfx(
      [section('a', 10)],
      { ...infos({ a: 10 }), clicks: { a: { cmp_k0_: many.slice(0, 15), cmp_k1_: many.slice(15) } } },
      undefined
    );

    expect(placed).toHaveLength(MAX_CLICKS_PER_SECTION);
    expect(placed[23].start).toBeCloseTo(2.3, 3);
  });

  it('bounds the render, and drops a press past the end of its section', () => {
    const sections = Array.from({ length: 6 }, (_, i) => section(`s${i}`, 5));
    const clicks = Object.fromEntries(
      sections.map((s) => [s.name, { k: Array.from({ length: 24 }, (_, i) => press(i * 0.2)) }])
    );
    const durations = Object.fromEntries(sections.map((s) => [s.name, 5]));

    expect(planSfx(sections, { ...infos(durations), clicks }, undefined)).toHaveLength(MAX_CLICKS);
    expect(planSfx([section('a', 3)], { ...infos({ a: 3 }), clicks: { a: { k: [press(3.5)] } } }, undefined)).toEqual(
      []
    );
  });

  it('plans nothing without clicks, and does not count as a sound effect', () => {
    expect(planSfx([section('a')], infos({ a: 5 }), undefined)).toEqual([]);
    expect(hasSfx([section('a')], undefined)).toBe(false);
    expect(hasSfx([section('a')], undefined, { a: { k: [press(1)] } })).toBe(true);
    expect(hasSfx([section('a')], undefined, { a: { k: [] } })).toBe(false);
  });
});

describe('the audio the QC expects', () => {
  const none = {
    durationSeconds: 5,
    fps: 30,
    audioExpected: false,
    normalize: null,
    loudnessTarget: { integrated: -16, truePeak: -1 },
  };

  it('counts the planned clicks as audio, once a section records them', () => {
    const project = new Project();

    project.qcExpectations = none;
    project.recordClicks('a', 'k', []);
    expect(project.qcExpectations.audioExpected).toBe(false);

    project.recordClicks('a', 'k', [press(1)]);
    expect(project.qcExpectations.audioExpected).toBe(true);
    expect(project.buildInfos.clicks).toEqual({ a: { k: [press(1)] } });
  });
});

describe('the clicks a render drops', () => {
  it('warns when the render holds more clicks than it plays, and not otherwise', () => {
    const warn: string[] = [];
    const logger = { warn: (message: string) => warn.push(message) };
    const sections = Array.from({ length: 6 }, (_, i) => section(`s${i}`, 5));
    const clicks = (count: number) =>
      Object.fromEntries(sections.map((s) => [s.name, { k: Array.from({ length: count }, (_, i) => press(i * 0.1)) }]));
    const ctx = (count: number) => ({ buildInfos: { ...infos({}), clicks: clicks(count) }, logger }) as never;

    warnClicksCapped(sections, ctx(10));
    expect(warn).toEqual([]);

    warnClicksCapped(sections, ctx(30));
    // One per section past its 24, and one for the render past its 96.
    expect(warn).toHaveLength(7);
    expect(warn.every((message) => message.includes('[cursor_clicks_capped]'))).toBe(true);
  });
});
