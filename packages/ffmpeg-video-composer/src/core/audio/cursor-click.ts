// The click a cursor press makes (`cursor.click.sound`): one short synthesized sample (a noise tick over a falling
// tone, core/audio/synth), the same on every platform and never a file, laid at each planned press by the sound-effect
// mix (editor/utils/sfx-plan.ts). A section keeps at most MAX_CLICKS_PER_SECTION presses (the earliest), so the mix
// stays bounded; its level is the click's peak. Pure.

import type { ComposedSound } from './synth/types';
import { PEAK_DBFS } from './synth/bounds';
import { soundFileName } from './sfx-cue';

/** A press: seconds in the section, and the click's peak (0..1, full scale = 1). */
export interface ClickCue {
  at: number;
  volume: number;
}

/** About -24 dBFS: soft, under any music bed. */
export const CLICK_DEFAULT_VOLUME = 0.063;
/** At most this many clicks a section, whatever its cursors plan. */
export const MAX_CLICKS_PER_SECTION = 24;
/** At most this many clicks in a render (the sound-effect cap does not count them). */
export const MAX_CLICKS = 96;
/** The click draws noise: a fixed seed makes it one file for every press, identical on every run. */
export const CLICK_SEED = 262;

export const CLICK_SOUND: ComposedSound = {
  length: 0.04,
  layers: [
    {
      source: 'noise',
      color: 'white',
      gain: 0.5,
      length: 0.012,
      envelope: { attack: 0.0005, decay: 0.01 },
      filter: { type: 'highpass', cutoff: 2500 },
    },
    {
      source: 'tone',
      wave: 'sine',
      pitch: { from: 1900, to: 700, time: 0.03 },
      gain: 1,
      length: 0.035,
      envelope: { attack: 0.0005, decay: 0.03 },
    },
  ],
};

/** `cursor.click.sound` read: null when off, else the peak the click plays at. */
export function clickVolume(sound: boolean | { volume?: number } | undefined): number | null {
  if (sound === undefined || sound === false) return null;

  return sound === true ? CLICK_DEFAULT_VOLUME : (sound.volume ?? CLICK_DEFAULT_VOLUME);
}

/** The mix gain that plays the click (normalised to the synth's peak) at `volume` as its own peak. */
export function clickGain(volume: number): number {
  return Number((volume / 10 ** (PEAK_DBFS / 20)).toFixed(4));
}

/** The build file of the click. */
export function clickFile(): string {
  return soundFileName(CLICK_SOUND, CLICK_SEED);
}
