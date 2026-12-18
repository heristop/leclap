import { declaredFields, coerceFieldValue, type FieldValue } from './fields';
import { expandRepeats } from './repeat';
import { opensSlot } from './section-slot';
import { gatesElements, gatesEntries, gatesSections } from './section-when';
import { expandPartialsSafe, type PartialExpansion } from './partials';
import { applyComparisonDurations } from './layout/comparison-timeline';
import { contentScopes, mergedScopes, type Scopes } from './scopes';
import { contentGateIssue, fillScopes } from './scope-fill';
import { prefillRefVariables, repeatScopeNames } from './prefill';
import type { VariableBudget } from './partial-budget';
import { requestBudget } from './request-budget';
import { PartialError } from './partial-error';

// The one entry point that turns authored sections into real ones: `repeat` first (a repeated partial ref
// is filled per item before it expands), then partials. Every consumer that used to call `expandPartialsSafe`
// goes through here, so validation, snapshots, `leclap resolve` and the build see the same sections.
//
// `values` are the raw field inputs of the render. Partials expand BEFORE the fields are resolved, so the
// list values a `repeat` needs are coerced here with the pure field coercion (core/fields/structured.ts);
// a value that does not fit its type is left to the field resolver to report. Without `values` (validating
// the template on its own), a list that has no default expands to one stand-in copy, so the section is still validated.
//
// Between the two, the `variables` of the partial refs are pre-filled (core/prefill.ts) from the fields, the
// project and the merged scopes of `global.scopes` (core/scopes.ts), so a partial that escapes its values gets
// the copy itself. After the partials, the merged scopes fill the rest of the descriptor (`global.fps`).

type Raw = Readonly<Record<string, unknown>>;

function isBag(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function owns(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function givenOrDefault(field: { name: string; default?: unknown }, values: Raw): unknown {
  const given = owns(values, field.name) ? values[field.name] : undefined;
  const blank = given === undefined || (typeof given === 'string' && given.trim() === '');

  return blank ? field.default : given;
}

// The coerced value of every declared field that has one (the value given, else its default).
function fieldValues(descriptor: unknown, values: Raw, structuredOnly: boolean): Record<string, FieldValue> {
  const global = isBag(descriptor) ? descriptor.global : undefined;
  const fields = declaredFields(global).filter(
    (field) => !structuredOnly || field.type === 'list' || field.type === 'object'
  );
  const entries = fields.flatMap((field): Array<[string, FieldValue]> => {
    const raw = givenOrDefault(field, values);
    const coerced = raw === undefined ? null : coerceFieldValue(field, raw);

    return coerced?.ok ? [[field.name, coerced.value]] : [];
  });

  return Object.fromEntries(entries);
}

/** The coerced value of every declared list and object field that has one (the value given, else its default). */
export function repeatValues(descriptor: unknown, values: Raw = {}): Record<string, FieldValue> {
  return fieldValues(descriptor, values, true);
}

function usesRepeat(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(usesRepeat);

  if (!isBag(node)) return false;

  return node.repeat !== undefined || Object.values(node).some(usesRepeat);
}

const DEFAULT_FPS = 30;

export interface ExpandOptions {
  /** Frame rate of the render; default: the descriptor's `global.fps`, then 30. */
  fps?: number;
  /** The `{{ project.* }}` values of the render (`ProjectConfig.project`): they back the merged scopes. */
  project?: Readonly<Record<string, unknown>>;
  /**
   * The text budget of the whole render or validation (core/partial-budget.ts), shared with the field pass that
   * follows; default: one for this call.
   */
  budget?: VariableBudget;
}

function descriptorFps(template: unknown): number | undefined {
  const global = isBag(template) ? template.global : undefined;
  const fps = isBag(global) ? global.fps : undefined;

  return typeof fps === 'number' && fps > 0 ? fps : undefined;
}

type Failure = Extract<PartialExpansion, { ok: false }>;

function failure(error: { path: string; message: string; code: string; hint?: string; suggestion?: unknown }): Failure {
  const { path, message, code, hint, suggestion } = error;

  return {
    ok: false,
    error: { path, message, code, ...(hint && { hint }), ...(suggestion !== undefined && { suggestion }) },
  };
}

export function expandSectionsSafe(template: unknown, values?: Raw, options: ExpandOptions = {}): PartialExpansion {
  // One text budget for every pass (core/partial-budget.ts): repeat, prefill, partials and the merged scopes.
  try {
    return expandWithin(template, values, options, options.budget ?? requestBudget());
  } catch (error) {
    if (!(error instanceof PartialError)) throw error;

    return failure(error);
  }
}

function expandWithin(template: unknown, values: Raw | undefined, options: ExpandOptions, budget: VariableBudget) {
  const project = { ...options.project };
  const merged = isBag(template) ? mergedScopes(template, scopeContent(template, values), project) : {};
  // What of the scopes came from content (the project block, the render's values), not the template's defaults.
  const content = {
    project,
    ...(isBag(template) ? contentScopes(template, scopeContent(template, values), project) : {}),
  };
  // Only what reaches a scope: an unrelated project block or a field of a template with no scope is not read here.
  const { project: _project, ...reachable } = content;
  const gate = contentGateIssue(reachable);

  if (gate) return failure(gate);

  const expansion = expandAuthored(template, values, { project, ...merged }, content, budget);

  if (!expansion.ok || !isBag(expansion.data)) return expansion;

  // The merged scopes outside the partial refs: `global.fps`, a watermark, a section the template wrote itself.
  // What they write is a value: escaped in markup, refused in a raw filter value (core/scope-fill.ts).
  const known = new Set(['project', ...Object.keys(merged), ...fieldNames(template)]);
  const scoped = fillScopes(expansion.data, merged, known, content, budget);
  // Validating the template on its own, a placeholder with no value yet is not a finding.
  const issue = scoped.issues.find((found) => values !== undefined || found.code !== 'scope_unresolved');

  return issue ? failure(issue) : timed(scoped.descriptor, expansion.warnings ?? [], options.fps);
}

function fieldNames(template: unknown): string[] {
  return declaredFields(isBag(template) ? template.global : undefined).map((field) => field.name);
}

// A comparison section lasts what its captures, slow motion and hold add up to.
function timed(
  scoped: Record<string, unknown>,
  found: NonNullable<Extract<PartialExpansion, { ok: true }>['warnings']>,
  renderFps: number | undefined
): PartialExpansion {
  const fps = renderFps ?? descriptorFps(scoped) ?? DEFAULT_FPS;
  const { descriptor, findings } = applyComparisonDurations(scoped, fps);
  const warnings = [...found, ...findings];

  return warnings.length > 0 ? { ok: true, data: descriptor, warnings } : { ok: true, data: descriptor };
}

// What the render gives a merged scope: its values as given, the declared fields as their typed value.
function scopeContent(template: unknown, values: Raw | undefined): Record<string, unknown> {
  return values === undefined ? {} : { ...values, ...fieldValues(template, values, false) };
}

// The keys of every `variables` object (global, partial defaults, refs): names a later pass fills.
function variableNames(node: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const item of node as unknown[]) variableNames(item, found);

    return found;
  }

  if (!isBag(node)) return found;

  if (isBag(node.variables)) for (const key of Object.keys(node.variables)) found.add(key);

  for (const value of Object.values(node)) variableNames(value, found);

  return found;
}

function repeated(
  template: Record<string, unknown>,
  values: Raw | undefined,
  scopes: Scopes,
  budget: VariableBudget
): PartialExpansion {
  const gates =
    gatesSections(template.sections) ||
    gatesElements(template.sections) ||
    gatesEntries(isBag(template.global) ? template.global.animations : undefined);

  const slots = opensSlot(template.sections);

  if (!(usesRepeat(template.sections) || usesRepeat(template.partials) || gates || slots)) {
    return { ok: true, data: template };
  }

  // An item is content: a text of it may not carry a placeholder any later pass would fill.
  const known = [
    ...Object.keys(scopes),
    ...repeatScopeNames([template.sections, template.partials]),
    ...variableNames(template),
  ];
  const { descriptor, errors } = expandRepeats(template, fieldValues(template, values ?? {}, false), {
    lenient: values === undefined,
    known,
    budget,
  });

  return errors.length > 0 ? failure(errors[0]) : { ok: true, data: descriptor };
}

function expandAuthored(
  template: unknown,
  values: Raw | undefined,
  scopes: Scopes,
  content: Scopes,
  budget: VariableBudget
): PartialExpansion {
  if (!isBag(template)) return expandPartialsSafe(template, budget);

  const repeats = repeated(template, values, scopes, budget);

  if (!repeats.ok) return repeats;

  const filled = prefillRefVariables(repeats.data, {
    scopes,
    content,
    fields: fieldValues(template, values ?? {}, false),
    fieldNames: new Set(fieldNames(template)),
    repeatNames: repeatScopeNames([template.sections, template.partials]),
    lenient: values === undefined,
    budget,
  });

  return filled.errors.length > 0 ? failure(filled.errors[0]) : expandPartialsSafe(filled.descriptor, budget);
}

type Finding = NonNullable<Extract<PartialExpansion, { ok: true }>['warnings']>[number];

/**
 * The comparison pass again, on a descriptor whose declared fields and project are filled: a layout slot one of
 * them fills is only read by the schema now, so its duration, hold cues and anchors are worked out here (the pass
 * is a no-op on a section already timed). Returns the findings `reported` does not hold yet (same code and path).
 */
export function retimeComparisons<T>(
  descriptor: T,
  fps: number | undefined,
  reported: readonly Finding[] = []
): { descriptor: T; findings: Finding[] } {
  if (!isBag(descriptor)) return { descriptor, findings: [] };

  const timedOut = applyComparisonDurations(descriptor, fps ?? descriptorFps(descriptor) ?? DEFAULT_FPS);
  const seen = new Set(reported.map((found) => `${found.code} ${found.path}`));
  const findings = timedOut.findings.filter((found) => !seen.has(`${found.code} ${found.path}`));

  return { descriptor: timedOut.descriptor, findings };
}

/** The prefix of every finding the comparison pass reports (comparison_pane_off_frame, comparison_anchor_unused…). */
export const COMPARISON_FINDING = 'comparison_';
