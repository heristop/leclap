// The structural proof behind a redaction: in the section's built command, the clip's raw video stream is read by
// the redact chain (or by the engine's own time edits, which keep the pixels) and by nothing else, and the
// redacted pad feeds one leg. A section whose command fails it never renders: a redaction is never silently dropped.

import { RedactError } from '../presets/redact-chain';

// The footage graph's own nodes that read the raw clip before the section graph: kept windows and tone-map.
const TIME_EDIT_OUTPUT = /\[(?:fk\d*v|ftm)\]$/;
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

/** Throws `redact_unavailable` unless `command` redacts the clip stream `raw` (e.g. "1:v") before anything uses it. */
export function assertRedactedGraph(command: string, raw: string, section: string): void {
  const graph = /-filter_complex "([^"]*)"/.exec(command)?.[1];

  // A linear `-vf` chain carries the redact as its first filter.
  if (graph === undefined) {
    const chain = /-vf "([^"]*)"/.exec(command)?.[1] ?? command;
    const redact = chain.indexOf('rd_base');

    if (redact < 0) fail(section, 'options.redact did not reach the render command');

    if (/(?:^|,)(?:scale|pad)=/.test(chain.slice(0, redact))) fail(section, 'a scale or pad runs before the redact');

    return;
  }

  const statements = graph.split(';');

  if (!statements.some((statement) => statement.includes('[rd_base]'))) {
    fail(section, 'options.redact did not reach the render graph');
  }

  const leaks = statements.filter(
    (statement) =>
      inputPads(statement).includes(raw) && !statement.includes('[rd_base]') && !TIME_EDIT_OUTPUT.test(statement)
  );

  if (leaks.length > 0) fail(section, `a graph leg reads the unredacted clip (${leaks[0].slice(0, 80)}...)`);

  if (statements.filter((statement) => inputPads(statement).includes('rd_src')).length > 1) {
    fail(section, 'more than one graph leg reads the clip; a redacted clip can feed only one');
  }
}
