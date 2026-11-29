// The prose of the partials and their refs (partial.schemas.ts). Attached by describeSchemaDocs() (schema-docs.ts),
// keyed by schema then path.
import { PARTIAL_JOBS } from './partial.schemas';

export const PARTIAL_DOCS: Record<string, Record<string, string>> = {
  PARTIAL_REF_TIMING_FIELDS: {
    duration:
      'Total seconds for this use of the partial. Only the hold between envelope IN and OUT stretches: ' +
      'IN keeps its times, OUT (exits) shifts by the extra. Shorter than IN + OUT compresses both ' +
      '(partial_compressed).',
  },
  PARTIAL_REF_VARIABLE_FIELDS: {
    variables:
      'Values substituted into the partial’s `{{ key }}` placeholders, so one partial serves many ' +
      'slots: text, or a number, boolean, list or object that a whole-string placeholder takes as it ' +
      'is; null leaves the slot out.',
    variant: 'One of the partial `variants`: its variables are laid over the defaults, under this ref `variables`.',
  },
  PartialAlignSchema: {
    '':
      'Snap a sync point of the partial onto a beat or cue by lengthening/shortening the section right ' +
      'before the ref. Every section up to the target must have a known duration.',
    sync: 'Id of one of the partial `syncPoints`.',
    to:
      'Where the sync point must land, in whole-video time: seconds, "beat:9", "bar:3" (needs ' +
      'global.beats) or "cue:drop" (a cue of an EARLIER section), each with an optional offset.',
  },
  PartialEnvelopeSchema: {
    '':
      'The partial motion envelope: IN (the first `in` s) and OUT (the last `out` s) are fixed; only ' +
      'the hold between them stretches when a ref sets `duration`. Without it the whole partial counts ' +
      'as IN (the tail holds).',
    in: 'Seconds of fixed intro motion from the partial start (entrances); never stretched.',
    out: 'Seconds of fixed outro motion before the partial end (exits); never stretched, only shifted.',
  },
  SyncPointSchema: {
    '': 'A named moment of the partial a ref can `align` to the music or another cue.',
    id: 'Name of the moment; exported as the cue "cue:<id>" on the expanded section.',
    offset: 'Seconds from the partial start, inside the IN envelope (e.g. when the logo lands).',
  },
  TemplatePartialSchema: {
    '': 'A reusable section fragment expanded into a template via `{ type: "partial", ref }`.',
    id: 'Stable id referenced by `{ type: "partial", ref }` sections.',
    description: 'Short human-readable summary of the partial.',
    variables:
      'Default `{{ key }}` values, overridden per ref: text, or a number, boolean, list or object that ' +
      'a whole-string placeholder takes as it is; null leaves the slot out.',
    variants:
      'Named variable sets laid over the defaults when a ref asks for one (`"variant": "portrait"`): ' +
      'the geometry of another frame, say. The variables of the ref still win.',
    escape:
      'Every variable is untrusted copy: escaped in the `html` of an html layer, and refused ' +
      '(partial_variable_unsafe) in `css`, a style element, a style attribute or an unquoted attribute ' +
      'when it holds { } ; < > url( image-set( expression( @import, a backslash or a comment (unquoted ' +
      'attribute: also a space, a quote or =), or in a raw filter value when it holds a filtergraph ' +
      'separator. Default false: values as given.',
    sections: 'The real sections this partial expands into (validated once inlined).',
    syncPoints: 'Named moments (offset ≤ envelope.in) exported as section cues and targeted by a ref `align`.',
    jobs: `Rhetorical purpose of the partial, for agents choosing one: ${PARTIAL_JOBS.join(', ')}.`,
    useWhen: 'One sentence: the situation this partial is right for.',
    avoidWhen: 'One sentence: the situation where it reads wrong.',
  },
};
