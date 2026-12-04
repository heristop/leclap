import { applyVariables, spendBudget, type PartialValue } from './partial-variables';
import { requestBudget } from './request-budget';
import { expansionBudget } from './partial-budget';
import { ELEMENT_LISTS } from './section-when';
import type { TemplateDescriptor } from '../schemas/template.schemas';

type Variables = Record<string, PartialValue>;

interface SectionLike {
  type?: string;
  name?: string;
  ref?: string;
  sections?: unknown;
  repeat?: unknown;
  variables?: Record<string, PartialValue>;
  variant?: string;
}

interface PartialLike {
  sections?: unknown;
  variables?: Variables;
  variants?: Record<string, Variables>;
}

const WHOLE_PLACEHOLDER = /^\{\{[^{}]*\}\}$/;

// What the ref gives, without the variables a registered partial has a default for that the ref leaves to a
// placeholder (`"{{ item.steps }}"`): the walk reads the authored template, where such a value is no list or object a
// gate could look into, so the partial's own default stands for it.
function givenBy(partial: PartialLike | undefined, ref: { variables?: Variables }): Variables {
  const defaults = partial?.variables ?? {};

  return Object.fromEntries(
    Object.entries(ref.variables ?? {}).filter(
      ([name, value]) => !(name in defaults && typeof value === 'string' && WHOLE_PLACEHOLDER.test(value))
    )
  );
}

// The partial's defaults, the variant the ref asks for, then the ref's own variables (as core/partials.ts).
function variablesOf(partial: PartialLike | undefined, ref: { variant?: string; variables?: Variables }): Variables {
  const variant = Object.entries(partial?.variants ?? {}).find(([name]) => name === ref.variant)?.[1];

  return { ...partial?.variables, ...variant, ...givenBy(partial, ref) };
}

type Bag = Record<string, unknown>;

const GATE_NAME = /^!?(\w+)/;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Whether every test of the section's `$when` names a variable of the enclosing inline partials.
function gatedByVariables(section: Bag, names: ReadonlySet<string>): boolean {
  const tests = Array.isArray(section.$when) ? section.$when : [section.$when];

  return tests.every((test) => typeof test === 'string' && names.has(GATE_NAME.exec(test)?.[1] ?? ''));
}

// A section or element of an inline partial as this guard reads it before the repeat pass: a `$when` on content
// (a declared field, a repeat scope) is decided per content there (core/repeat-gate.ts), so it is walked as
// authored, without it; a gate on the partial's own variables stays for applyVariables.
function ungated(node: Bag, names: ReadonlySet<string>): Bag {
  const { $when: when, ...rest } = node;

  return when === undefined || gatedByVariables(node, names) ? node : rest;
}

// The section with the content gates of its elements (graphics, inputs, filters) read as authored.
function withAuthoredElements(section: Bag, names: ReadonlySet<string>): Bag {
  const lists = ELEMENT_LISTS.filter((key) => Array.isArray(section[key]));

  if (lists.length === 0) return section;

  const elements: Bag = {};

  for (const key of lists) {
    elements[key] = (section[key] as unknown[]).map((entry) => (isBag(entry) ? ungated(entry, names) : entry));
  }

  return { ...section, ...elements };
}

// The sections of an inline partial as this guard reads them before the repeat pass (see `ungated`).
function asAuthored(sections: unknown[], names: ReadonlySet<string>): unknown[] {
  return sections.map((section) => {
    if (!isBag(section)) return section;

    const kept = withAuthoredElements(ungated(section, names), names);
    const ref = typeof kept.ref === 'string' ? kept.ref.trim() : '';

    if (kept.type !== 'partial' || ref !== '' || !Array.isArray(kept.sections)) return kept;

    const inner = new Set([...names, ...Object.keys(isBag(kept.variables) ? kept.variables : {})]);

    return { ...kept, sections: asAuthored(kept.sections, inner) };
  });
}

/** Fail before composition if an active section (including a nested partial) still needs an effect backend. */
export function assertEffectsResolved(descriptor: unknown): TemplateDescriptor {
  if (!descriptor || typeof descriptor !== 'object') return descriptor as TemplateDescriptor;

  const template = descriptor as { sections?: unknown; partials?: unknown };
  const registry = new Map<string, unknown>();

  if (Array.isArray(template.partials)) {
    for (const partial of template.partials) {
      if (partial && typeof partial === 'object') {
        const candidate = partial as { id?: string };

        if (typeof candidate.id === 'string') registry.set(candidate.id, partial);
      }
    }
  }

  const active = new Set<unknown>();
  // One budget for the walk, as the expansion has (core/partials.ts): refs cannot multiply the work.
  const budget = expansionBudget(requestBudget());

  // The sections of a partial, filled with its variables; the template's own sections are checked as authored.
  function check(sections: unknown, variables?: Variables): void {
    if (!Array.isArray(sections) || active.has(sections)) return;
    active.add(sections);
    spendBudget(budget, 'sections', sections.length);

    const filled = variables ? applyVariables(sections, variables, { path: 'sections', budget }) : sections;

    for (const section of filled) checkSection(section);
    active.delete(sections);
  }

  function checkSection(section: unknown): void {
    if (!section || typeof section !== 'object') return;
    const candidate = section as SectionLike;

    if (candidate.type === 'effect') {
      throw new Error(
        `effect_backend_unavailable: section "${candidate.name ?? '(unnamed)'}" must be resolved before composition`
      );
    }

    if (candidate.type === 'partial') checkPartial(candidate);
  }

  function checkPartial(candidate: SectionLike): void {
    // The sections of an inline repeat are its template: the gates and slots in them name the item, which the
    // expansion reads per copy, so they are walked as authored. A repeated ref still reads its partial below.
    if (candidate.repeat !== undefined && Array.isArray(candidate.sections)) {
      check(candidate.sections);

      return;
    }

    const ref = typeof candidate.ref === 'string' ? candidate.ref.trim() : '';
    const partial = registry.get(ref) as PartialLike | undefined;
    const variables = variablesOf(partial, candidate);

    if (ref === '' && Array.isArray(candidate.sections)) {
      check(asAuthored(candidate.sections, new Set(Object.keys(variables))), variables);

      return;
    }

    check(partial?.sections ?? candidate.sections, variables);
  }

  check(template.sections);

  return descriptor;
}
