// The fingerprint a transcript pin records of its source section's edits (meta.resolved.transcripts[].edit):
// the options the source-to-section mapping reads (core/captions/transcript-time.ts), with every spelling of
// the default silence trim folded into one, printed canonically and hashed, so `transcript_edit_changed` can
// tell a section re-cut since its words were pinned. Pure, and its only import (the trim defaults of
// core/footage/keep-ranges.ts) is pure too, so the on-device app fingerprints its pins the same way.

import { FILLER_DEFAULTS, TRIM_SILENCE_DEFAULTS } from '../footage/keep-ranges';

/** The section options a transcript's source-to-section mapping reads (core/captions/transcript-time.ts). */
const EDIT_FIELDS = ['clip', 'keep', 'trimSilence', 'speedRamp', 'freeze', 'speed', 'duration'] as const;

// JSON with sorted keys: the same edits always print the same, whatever order they were authored in.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;

  if (value === undefined) return 'null';

  if (value === null || typeof value !== 'object') return JSON.stringify(value);

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : Number(a > b)));

  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
}

// FNV-1a, 32 bits: a change detector, not a security digest, and the same on every platform.
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;

  for (const char of text) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
}

// Existing pins hash the authored object. Enumerate the equivalent legacy forms once:
// each default may have been spelled out or omitted, including edges: true.
function defaultTrimForms(): Record<string, unknown>[] {
  let gaps: Record<string, number>[] = [{}];

  for (const [key, value] of Object.entries(TRIM_SILENCE_DEFAULTS)) {
    gaps = [...gaps, ...gaps.map((gap) => ({ ...gap, [key]: value }))];
  }

  return gaps.flatMap((gap) => [{ gaps: gap }, { edges: true, gaps: gap }]);
}

const DEFAULT_TRIMS = defaultTrimForms();
const DEFAULT_TRIM_KEYS = new Set(DEFAULT_TRIMS.map(canonical));

function editFields(options: unknown): Record<string, unknown> {
  const source = (options && typeof options === 'object' ? options : {}) as Record<string, unknown>;

  return Object.fromEntries(EDIT_FIELDS.map((field) => [field, source[field]]));
}

/** Hash of any JSON-like value, the way the edit fingerprint prints it (sorted keys), as `fnv1a:<hex>`. */
export function fingerprintOf(value: unknown): string {
  return `fnv1a:${fnv1a(canonical(value))}`;
}

// The filler request with its defaults spelled out, so authoring them or not hashes the same.
function foldFillers(trim: unknown): unknown {
  const fillers = (trim as { fillers?: Record<string, unknown> } | null)?.fillers;

  if (typeof trim !== 'object' || trim === null || fillers === undefined) return trim;

  return { ...trim, fillers: { margin: FILLER_DEFAULTS.margin, words: [], ...fillers } };
}

function usesDefaultTrim(trim: unknown): boolean {
  return trim === true || (typeof trim === 'object' && trim !== null && DEFAULT_TRIM_KEYS.has(canonical(trim)));
}

function fingerprint(fields: Record<string, unknown>): string {
  return `fnv1a:${fnv1a(canonical(fields))}`;
}

/** Deterministic fingerprint of the edits that map source words to section time. */
export function editFingerprint(options: unknown): string {
  const fields = editFields(options);

  if (usesDefaultTrim(fields.trimSilence)) fields.trimSilence = { gaps: {} };

  fields.trimSilence = foldFillers(fields.trimSilence);

  return fingerprint(fields);
}

export function matchesEditFingerprint(options: unknown, saved: string): boolean {
  if (editFingerprint(options) === saved) return true;

  const fields = editFields(options);

  return (
    usesDefaultTrim(fields.trimSilence) &&
    DEFAULT_TRIMS.some((trimSilence) => fingerprint({ ...fields, trimSilence }) === saved)
  );
}
