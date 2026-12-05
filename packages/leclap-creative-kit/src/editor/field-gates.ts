// Which declared fields gate a template's parts with `$when` (a section, a partial reference, or an element of
// one), and the on/off toggles among them. Reads the authored top level only: names that are not declared fields
// (repeat scopes, partial variables) are ignored. Pure, shared by both apps' forms and renders.
import type { TemplateField } from 'ffmpeg-video-composer/src/schemas/fields.schemas.ts';
import type { TemplateDescriptor } from 'ffmpeg-video-composer/src/core/types.d.ts';
import { declaredFields } from 'ffmpeg-video-composer/src/core/fields/declared.ts';
import { whenTests } from 'ffmpeg-video-composer/src/core/section-when.ts';
import { isToggleSpec, TOGGLE_OFF, TOGGLE_ON } from 'ffmpeg-video-composer/src/core/fields/toggle-field.ts';

export { TOGGLE_OFF, TOGGLE_ON };

type ElementList = 'graphics' | 'inputs' | 'filters';

export type GateTarget =
  | { kind: 'section'; index: number; type: string; name?: string; ref?: string }
  | { kind: 'element'; section: number; list: ElementList; index: number; id?: string }
  | { kind: 'global-animation'; index: number; id?: string };

export interface FieldGate {
  field: TemplateField;
  targets: GateTarget[];
}

type Bag = Record<string, unknown>;

const ELEMENT_LISTS = ['graphics', 'inputs', 'filters'] as const;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function headsOf(gate: unknown): string[] {
  return [...new Set((whenTests(gate) ?? []).map((test) => test.name.split('.')[0]))];
}

function sectionTarget(section: Bag, index: number): GateTarget {
  const target: GateTarget = { kind: 'section', index, type: text(section.type) ?? '' };
  const name = text(section.name);
  const ref = text(section.ref);

  if (name !== undefined) target.name = name;

  if (ref !== undefined) target.ref = ref;

  return target;
}

function elementTarget(entry: Bag, section: number, list: ElementList, index: number): GateTarget {
  const target: GateTarget = { kind: 'element', section, list, index };
  const id = text(entry.id);

  if (id !== undefined) target.id = id;

  return target;
}

function animationTarget(entry: Bag, index: number): GateTarget {
  const target: GateTarget = { kind: 'global-animation', index };
  const id = text(entry.id);

  if (id !== undefined) target.id = id;

  return target;
}

function listTargets(entries: unknown, make: (entry: Bag, index: number) => GateTarget): [string, GateTarget][] {
  if (!Array.isArray(entries)) return [];

  return entries.flatMap((entry, index) =>
    isBag(entry) ? headsOf(entry.$when).map((head): [string, GateTarget] => [head, make(entry, index)]) : []
  );
}

// Authored top level only, by decision: sections nested inside an inline partial are not read.
function allTargets(descriptor: TemplateDescriptor): [string, GateTarget][] {
  const sections = Array.isArray(descriptor.sections) ? (descriptor.sections as unknown[]) : [];
  const fromSections = sections.flatMap((section, index) => {
    if (!isBag(section)) return [];

    const own = headsOf(section.$when).map((head): [string, GateTarget] => [head, sectionTarget(section, index)]);

    return [
      ...own,
      ...ELEMENT_LISTS.flatMap((list) =>
        listTargets(section[list], (entry, at) => elementTarget(entry, index, list, at))
      ),
    ];
  });
  const global = isBag(descriptor.global) ? descriptor.global : {};

  return [...fromSections, ...listTargets(global.animations, animationTarget)];
}

/**
 * A toggle is an enum field whose options are exactly `on` and `off` with a default of `on` or `off` (the engine's
 * own predicate, core/fields/toggle-field.ts). An on/off enum with no default is not one: the engine reads no answer
 * as a failed `x=on` and drops the part, so the builders show it as the ordinary required select.
 */
export function isToggleField(field: TemplateField): boolean {
  return isToggleSpec(field);
}

/**
 * The declared fields that gate at least one part of the template, in declaration order, with what they gate.
 * Inverse gates (`!x`, `x=off`) are listed too; only `optionalClipSections` requires the single `<toggle>=on` test.
 */
export function fieldGates(descriptor: TemplateDescriptor): FieldGate[] {
  const targets = allTargets(descriptor);

  return declaredFields(descriptor.global).flatMap((field) => {
    const gated = targets.filter(([head]) => head === field.name).map(([, target]) => target);

    return gated.length > 0 ? [{ field, targets: gated }] : [];
  });
}

export function toggleGates(descriptor: TemplateDescriptor): FieldGate[] {
  return fieldGates(descriptor).filter((gate) => isToggleField(gate.field));
}

/** The toggle a section is gated on by the single test `<toggle>=on`, if it is. */
function onlyToggle(section: Bag, toggles: ReadonlySet<string>): string | undefined {
  const tests = whenTests(section.$when);

  if (tests?.length !== 1) return undefined;

  const [test] = tests;

  return !test.not && test.expected === TOGGLE_ON && toggles.has(test.name) ? test.name : undefined;
}

/**
 * The `project_video` sections whose own `$when` is the single test `<toggle>=on`: clip name to toggle field. Only
 * these count as optional clips in the builders (no footage needed, left out with their toggle). A clip behind any
 * other gate (`!x`, `x=off`, several tests, a field that is not a toggle) stays required to film; the web compile
 * still aligns its clips to the sections the engine keeps.
 */
export function optionalClipSections(descriptor: TemplateDescriptor): Map<string, string> {
  const toggles = new Set(toggleGates(descriptor).map((gate) => gate.field.name));
  const sections = Array.isArray(descriptor.sections) ? (descriptor.sections as unknown[]) : [];
  const clips = new Map<string, string>();

  for (const section of sections) {
    const name = isBag(section) && section.type === 'project_video' ? text(section.name) : undefined;
    const toggle = name !== undefined && isBag(section) ? onlyToggle(section, toggles) : undefined;

    if (name !== undefined && toggle !== undefined) clips.set(name, toggle);
  }

  return clips;
}

/**
 * The toggles of optional clips none of which is filmed. A toggle with one of its clips filmed is not forced:
 * filmed footage is never dropped silently, and its unfilmed siblings still need a clip like required ones.
 */
export function forcedOffToggles(descriptor: TemplateDescriptor, filmed: ReadonlySet<string>): Set<string> {
  const clips = [...optionalClipSections(descriptor)];
  const kept = new Set(clips.filter(([clip]) => filmed.has(clip)).map(([, toggle]) => toggle));

  return new Set(clips.map(([, toggle]) => toggle).filter((toggle) => !kept.has(toggle)));
}

/** The answers with the toggle of every optional clip group with nothing filmed forced off. */
export function resolveToggleAnswers(
  descriptor: TemplateDescriptor,
  answers: Readonly<Record<string, string>>,
  filmed: ReadonlySet<string>
): Record<string, string> {
  const forced = [...forcedOffToggles(descriptor, filmed)].map((toggle): [string, string] => [toggle, TOGGLE_OFF]);

  return { ...answers, ...Object.fromEntries(forced) };
}

// The answer the engine reads (expand-sections givenOrDefault): a blank answer means the default.
function answerOrDefault(answers: Readonly<Record<string, string>>, field: TemplateField | undefined, name: string) {
  const given = Object.prototype.hasOwnProperty.call(answers, name) ? answers[name] : undefined;
  const blank = given === undefined || given.trim() === '';

  return blank ? field?.default : given;
}

/** The optional clips whose toggle answer (or default, when blank) is off. */
export function droppedClipSections(
  descriptor: TemplateDescriptor,
  answers: Readonly<Record<string, string>>
): Set<string> {
  const fields = new Map(declaredFields(descriptor.global).map((field) => [field.name, field]));
  const dropped = [...optionalClipSections(descriptor)].filter(
    ([, toggle]) => answerOrDefault(answers, fields.get(toggle), toggle) === TOGGLE_OFF
  );

  return new Set(dropped.map(([clip]) => clip));
}
