// The partial vocabulary of the motion catalog: how an agent picks a partial for its rhetorical job and
// re-times it (envelope, duration, sync points, align), plus a summary of any partial registry — the
// partials a sample embeds (MCP get_samples) or a catalog ships — without their section bodies.

import { PARTIAL_JOB_DESCRIPTIONS } from '../../schemas/partial.schemas';

export const PARTIAL_GUIDE = {
  jobs: PARTIAL_JOB_DESCRIPTIONS,
  definition: {
    envelope:
      '{ in, out }: seconds of fixed intro (entrances) and outro (exits). Only the hold between them stretches.',
    syncPoints: '[{ id, offset }]: named moments inside IN (offset ≤ envelope.in), exported as "cue:<id>".',
    jobs: 'The rhetorical jobs the partial does (see jobs); pick partials by job, not by look.',
    useWhen: 'One sentence: the situation it is right for.',
    avoidWhen: 'One sentence: the situation where it reads wrong.',
    escape:
      'true: every variable is untrusted copy, escaped in an html layer `html` and refused in `css`, a style ' +
      'element, a style attribute or an unquoted attribute when it holds { } ; < > url( image-set( expression( ' +
      '@import, a backslash or a comment, and in a raw filter value (filters[].values.<key> but text) when it ' +
      'holds a filtergraph separator. Set it on a partial fed by a content file.',
    variants:
      '{ name: { variable: value } }: variable sets for another frame (portrait), picked by a ref with "variant".',
    $when:
      'On any object of the sections or of a typed variable: a variable name (or a list). The object is dropped ' +
      'while one of them is null, false or an empty text, so one variable switches off everything that depends on it. ' +
      '"name=value" also needs that value, and a leading ! negates a test ("!mark", "!style=kinetic").',
  },
  ref: {
    duration:
      'Total seconds for this use. IN keeps its times, OUT shifts by the extra; the section holding the end of the ' +
      'hold absorbs it. Shorter than in + out compresses both proportionally (motion warning partial_compressed).',
    variant: 'One of the partial variants: laid over its defaults, under the variables of the ref.',
    align:
      '{ sync, to }: resize the section right before the ref so the sync point lands on "beat:n", "bar:n", ' +
      '"cue:name" of an earlier section, or seconds. Every earlier section needs options.duration.',
  },
  rules: [
    'Choose a partial for its job: one brand partial to open or close, one compare/ask card per question.',
    'Stretch with duration instead of editing the partial: its entrances and exits keep their timing.',
    'Land the partial on the music: align its sync point to a downbeat ("bar:5") rather than padding by hand.',
    'Inside the partial, time fields can reference the exported cue: "cue:logo + 0.2".',
  ],
  errors: [
    'partial_duration_unknown',
    'partial_envelope_invalid',
    'invalid_partial_ref',
    'align_unknown_sync',
    'align_unknown_cue',
    'align_unresolvable',
    'align_unreachable',
    'align_nested',
    'partial_variables_too_large',
    'partial_variables_too_deep',
    'partial_expansion_too_large',
    'partial_variable_unsafe',
    'partial_when_unknown',
    'partial_when_invalid',
    'partial_unknown_variant',
  ],
};

export interface PartialSummary {
  id: string;
  description?: string;
  jobs?: string[];
  useWhen?: string;
  avoidWhen?: string;
  envelope?: { in: number; out: number };
  syncPoints?: Array<{ id: string; offset: number }>;
  variables?: string[];
  /** Natural length in seconds, when every section declares options.duration. */
  duration?: number;
}

type PartialLike = {
  id: string;
  description?: string;
  jobs?: string[];
  useWhen?: string;
  avoidWhen?: string;
  envelope?: { in: number; out: number };
  syncPoints?: Array<{ id: string; offset: number }>;
  variables?: Record<string, unknown>;
  sections?: unknown[];
};

function naturalLength(sections: unknown[] | undefined): number | undefined {
  let total = 0;

  for (const section of sections ?? []) {
    const duration = (section as { options?: { duration?: unknown } }).options?.duration;

    if (typeof duration !== 'number') return undefined;
    total += duration;
  }

  return Number(total.toFixed(6));
}

/** Agent-facing summaries of a partial registry: what each is for and how it can be re-timed. */
export function partialCatalog(partials: readonly PartialLike[]): PartialSummary[] {
  return partials.map(({ sections, variables, ...meta }) => ({
    ...meta,
    ...(variables && { variables: Object.keys(variables) }),
    ...(naturalLength(sections) !== undefined && { duration: naturalLength(sections) }),
  }));
}
