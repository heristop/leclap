import type { ScopeRuleFinding } from '../core/scopes';

// The transitions of a video whose sections share one picture behind them (`theme.backdrop`). Part of
// evidenceScopeRule (schemas/evidence-rules.ts), Node only.

// The transitions that leave a pixel alone when both sides show the same one: the blends, the wipes and the openings.
// Every other one slides, scales, blurs or flashes the whole frame, so the picture jumps between two sections that
// share it. Read from a render of each FFmpeg transition between two copies of one picture
// (tests/evidence-backdrop.test.ts).
export const STILL_TRANSITIONS: readonly string[] = [
  'cut',
  'fade',
  'fadefast',
  'fadeslow',
  'distance',
  'dissolve',
  'radial',
  'wipeleft',
  'wiperight',
  'wipeup',
  'wipedown',
  'wipetl',
  'wipetr',
  'wipebl',
  'wipebr',
  'smoothleft',
  'smoothright',
  'smoothup',
  'smoothdown',
  'circleclose',
  'circleopen',
  'horzclose',
  'horzopen',
  'vertclose',
  'vertopen',
  'diagbl',
  'diagbr',
  'diagtl',
  'diagtr',
  'hlslice',
  'hrslice',
  'vuslice',
  'vdslice',
  'hlwind',
  'hrwind',
  'vuwind',
  'vdwind',
  'iris',
];

function valueOf(holder: unknown, key: string): unknown {
  return typeof holder === 'object' && holder !== null ? (holder as Record<string, unknown>)[key] : undefined;
}

/** Names the transition that would move or flash the backdrop between two sections that share it. */
export function backdropFindings(merged: unknown): ScopeRuleFinding[] {
  const transition = valueOf(merged, 'transition');
  const type = typeof transition === 'string' ? transition : valueOf(transition, 'type');

  if (typeof valueOf(valueOf(merged, 'theme'), 'backdrop') !== 'string') return [];

  if (typeof type !== 'string' || STILL_TRANSITIONS.includes(type)) return [];

  return [
    {
      path: 'transition.type',
      code: 'evidence_backdrop_transition',
      message: `the transition "${type}" moves or flashes the whole frame, so theme.backdrop jumps between two sections that share it`,
      hint: 'Use fade (the default), dissolve or a wipe: they leave a shared picture still.',
      severity: 'warn',
    },
  ];
}
