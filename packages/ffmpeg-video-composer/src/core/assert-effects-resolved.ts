import { applyVariables, spendBudget, type PartialValue } from './partial-variables';
import { requestBudget } from './request-budget';
import { expansionBudget } from './partial-budget';
import type { TemplateDescriptor } from '../schemas/template.schemas';

type Variables = Record<string, PartialValue>;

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
    const candidate = section as {
      type?: string;
      name?: string;
      ref?: string;
      sections?: unknown;
      repeat?: unknown;
      variables?: Record<string, PartialValue>;
      variant?: string;
    };

    if (candidate.type === 'effect') {
      throw new Error(
        `effect_backend_unavailable: section "${candidate.name ?? '(unnamed)'}" must be resolved before composition`
      );
    }

    if (candidate.type !== 'partial') return;

    // The sections of a repeat are its template: the gates and slots in them name the item, which the expansion
    // reads per copy, so they are walked as authored.
    if (candidate.repeat !== undefined) {
      check(candidate.sections);

      return;
    }

    const ref = typeof candidate.ref === 'string' ? candidate.ref.trim() : '';
    const partial = registry.get(ref) as PartialLike | undefined;

    check(partial?.sections ?? candidate.sections, variablesOf(partial, candidate));
  }

  check(template.sections);

  return descriptor;
}
