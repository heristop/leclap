import data from './autotrim-take.json';
import type { JoinClip } from './join-output';
import type { TakeCut, TakeWord } from './take.logic';

/** The interview shown on the page, as measured: scripts/autotrim-take.ts writes it, with the sound of its joins. */
export interface AutotrimTake {
  /** Seconds as filmed. */
  duration: number;
  /** Levels per second. */
  rate: number;
  cuts: readonly TakeCut[];
  words: readonly TakeWord[];
  /** What is heard around each cut, in seconds as filmed, and where both sides are in the sound file. */
  joins: readonly (JoinClip & { from: number; to: number })[];
  levels: { before: readonly number[]; after: readonly number[] };
}

export const AUTOTRIM_TAKE: AutotrimTake = data;
export const AUTOTRIM_JOINS_URL = '/videos/autotrim/joins.m4a';
