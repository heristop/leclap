// The agent terminal's script and its clock, pure so they unit-test without a page. The section hands one scroll
// progress (0..1) to `frameAt`, which says how far each line has got: a command types a character at a time, a
// prompt streams a word at a time, a tool call runs and then reports, and the render tool's run is the preview's
// progress bar. Everything after `end` is the finished session, held while the preview plays.
import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';

export type Tone = 'ok' | 'muted' | 'warn' | 'error' | 'brand';

export type ScriptLine =
  | { kind: 'command'; text: string }
  | { kind: 'output'; text: string; tone?: Tone }
  | { kind: 'prompt'; text: string }
  | { kind: 'note'; text: string }
  | { kind: 'tool'; name: string; result: string; status: 'ok' | 'warn' | 'error'; ms: number; render?: boolean };

export interface Cue {
  line: ScriptLine;
  at: number;
  end: number;
}

export interface Row {
  line: ScriptLine;
  /** What has been typed so far: the whole text once the line is done; a tool's name while it runs. */
  text: string;
  /** Still typing, or a tool still running. */
  typing: boolean;
}

export type Phase = 'idle' | 'rendering' | 'ready';

export interface Frame {
  rows: Row[];
  phase: Phase;
  /** The render's progress, 0..1: 0 before the render tool runs, 1 once it has reported. */
  render: number;
}

/** How much of the scroll a line takes, in shares of the script: typing reads, a printed line just lands. */
const weight = (line: ScriptLine): number => {
  if (line.kind === 'command') return 2 + line.text.length / 8;

  if (line.kind === 'prompt') return 3 + line.text.split(' ').length / 3;

  if (line.kind === 'tool') return line.render ? 7 : 3;

  if (line.kind === 'note') return 1.5;

  return 0.8;
};

/** A short beat between lines, so one never starts on the frame the last one ends. */
const GAP = 0.6;

/** Lays the script out over 0..end, in order, each line's share of the scroll proportional to its weight. */
export const scheduleScript = (lines: ScriptLine[], end: number): Cue[] => {
  const total = lines.reduce((sum, line) => sum + weight(line) + GAP, 0);
  const unit = end / total;
  let cursor = 0;

  return lines.map((line) => {
    const at = cursor + GAP * unit;
    const span = weight(line) * unit;

    cursor = at + span;

    return { line, at, end: at + span };
  });
};

const progressOf = ({ at, end }: Cue, p: number): number => clamp01((p - at) / (end - at));

/** The first `share` of a text, cut on a whole character. */
const typedChars = (text: string, share: number): string => text.slice(0, Math.floor(text.length * share));

/** The first `share` of a text's words, so a prompt never stops halfway through one. */
const typedWords = (text: string, share: number): string => {
  const words = text.split(' ');

  return words.slice(0, Math.floor(words.length * share)).join(' ');
};

/** A tool call runs for the first part of its cue and reports for the rest. */
const RUNS_FOR = 0.7;

const rowAt = (cue: Cue, p: number): Row => {
  const share = progressOf(cue, p);
  const { line } = cue;

  if (line.kind === 'command') return { line, text: typedChars(line.text, share), typing: share < 1 };

  if (line.kind === 'prompt') return { line, text: typedWords(line.text, share), typing: share < 1 };

  if (line.kind === 'tool') return { line, text: line.name, typing: share < RUNS_FOR };

  return { line, text: line.text, typing: false };
};

const renderAt = (cues: Cue[], p: number): number => {
  const cue = cues.find(({ line }) => line.kind === 'tool' && line.render);

  if (!cue) return 0;

  return clamp01(progressOf(cue, p) / RUNS_FOR);
};

const phaseOf = (render: number): Phase => {
  if (render >= 1) return 'ready';

  if (render > 0) return 'rendering';

  return 'idle';
};

/**
 * The session at a progress: every line whose cue has started (and always the first, so the prompt line is there
 * from the start), each as far as it has got, with the preview's phase and the render's progress.
 */
export const frameAt = (cues: Cue[], p: number): Frame => {
  const started = cues.filter((cue, index) => index === 0 || p >= cue.at);
  const render = renderAt(cues, p);

  return { rows: started.map((cue) => rowAt(cue, p)), phase: phaseOf(render), render };
};
