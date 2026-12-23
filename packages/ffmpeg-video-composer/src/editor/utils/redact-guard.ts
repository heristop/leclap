// The structural proof behind a redaction: in the section's built command, the clip's raw video stream is read by
// the redact chain (or by the engine's own time edits, which keep the pixels) and by nothing else, and the
// redacted pad feeds one leg. A section whose command fails it never renders: a redaction is never silently dropped.

import type { Cutaway } from '@/core/types';
import { RedactError } from '../presets/redact-chain';

// What the footage graph's own nodes give when they read the raw clip before the section graph: the kept windows, the
// split that shares one read between them (`fwv`, in groups `fgv`), and the tone-map.
const TIME_EDIT_OUTPUT = /^(?:fk\d*v|f[gw]v\d+|ftm)$/;
// Every pad a time edit produces or re-splits: those, the frames of a blended join (`fl`, `fr`, `fj`), and `fsv` when
// the graph reads the edited clip more than once.
const TIME_EDIT_PAD = /^(?:fk\d*v|f[gw]v\d+|f[lrj]\d+v|ftm|fsv\d+)$/;
// The audio pads a time edit's nodes share with its video outputs (a concat emits both).
const TIME_EDIT_RESULT = /^(?:fk\d*[va]|f[gw]v\d+|f[lrj]\d+v|ftm|fsv\d+|fsil)$/;
// The pads that carry the whole edited clip, the only ones a redact may read.
const EDITED_CLIP = /^(?:fk\d*v|ftm|fsv\d+)$/;
const COLOUR_ALIAS = /^bt709\.\d+$/;
const TRAILING_PADS = /((?:\[[^\]]+\])+)$/;
const LEADING_PADS = /^((?:\[[^\]]+\])+)/;

function inputPads(statement: string): string[] {
  const lead = LEADING_PADS.exec(statement)?.[1] ?? '';

  return [...lead.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]);
}

function fail(section: string, reason: string): never {
  throw new RedactError(
    'redact_unavailable',
    `section "${section}": ${reason}; the render stops rather than leave a redaction out`
  );
}

function outputPads(statement: string): string[] {
  const tail = TRAILING_PADS.exec(statement)?.[1] ?? '';

  return [...tail.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]);
}

// A node of a time edit gives nothing else than the pads of one.
function isTimeEdit(statement: string): boolean {
  const outputs = outputPads(statement);

  return outputs.length > 0 && outputs.every((pad) => TIME_EDIT_OUTPUT.test(pad));
}

// Proves where the redact reads from, and that nothing frame-changing sits between the raw clip and it.
function assertRedactReadsTheClip(statements: string[], raw: string, section: string): void {
  const redact = statements.find(
    (statement) => inputPads(statement).length > 0 && outputPads(statement).includes('rd_base')
  );
  const source = redact ? inputPads(redact) : [];

  if (source.length !== 1 || !(source[0] === raw || COLOUR_ALIAS.test(source[0]) || EDITED_CLIP.test(source[0]))) {
    fail(section, `the redact reads "${source.join(',')}", not the raw clip or one of its time edits`);
  }

  const between = statements.filter(
    (statement) =>
      statement !== redact &&
      inputPads(statement).some((pad) => TIME_EDIT_PAD.test(pad)) &&
      !outputPads(statement).every((pad) => TIME_EDIT_RESULT.test(pad))
  );

  if (between.length > 0) {
    fail(section, `a graph node reads the clip before the redact (${between[0].slice(0, 80)}...)`);
  }
}

/** Throws `redact_unavailable` when a section with a redact carries cutaways (composited before the redact). */
export function assertNoCutaways(section: string, cutaways: Cutaway[] | undefined): void {
  if (!cutaways?.length) return;

  fail(
    section,
    `options.redact cannot combine with cutaways (the cutaway "${cutaways[0].url}" is composited before the redact could read the capture); remove the cutaways or the redact`
  );
}

/** Throws `redact_unavailable` unless `command` redacts the clip stream `raw` (e.g. "1:v") before anything uses it. */
export function assertRedactedGraph(command: string, raw: string, section: string): void {
  const graph = /-filter_complex "([^"]*)"/.exec(command)?.[1];

  // A linear `-vf` chain carries the redact as its first filter.
  if (graph === undefined) {
    const chain = /-vf "([^"]*)"/.exec(command)?.[1] ?? command;
    const redact = chain.indexOf('rd_base');

    if (redact < 0) fail(section, 'options.redact did not reach the render command');

    const reframing = /(?:^|,)(?:scale|pad|crop|zoompan|rotate|transpose)=/.test(chain.slice(0, redact));

    if (reframing) fail(section, 'a scale, pad, crop, zoom or rotate runs before the redact');

    return;
  }

  const statements = graph.split(';');

  if (!statements.some((statement) => statement.includes('[rd_base]'))) {
    fail(section, 'options.redact did not reach the render graph');
  }

  const leaks = statements.filter(
    (statement) => inputPads(statement).includes(raw) && !statement.includes('[rd_base]') && !isTimeEdit(statement)
  );

  if (leaks.length > 0) fail(section, `a graph leg reads the unredacted clip (${leaks[0].slice(0, 80)}...)`);

  assertRedactReadsTheClip(statements, raw, section);

  if (statements.filter((statement) => inputPads(statement).includes('rd_src')).length > 1) {
    fail(section, 'more than one graph leg reads the clip; a redacted clip can feed only one');
  }
}
