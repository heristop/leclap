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

// The partial's defaults, the variant the ref asks for, then the ref's own variables (as core/partials.ts).
function variablesOf(partial: PartialLike | undefined, ref: { variant?: string; variables?: Variables }): Variables {
  const variant = Object.entries(partial?.variants ?? {}).find(([name]) => name === ref.variant)?.[1];

  return { ...partial?.variables, ...variant, ...ref.variables };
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
      variables?: Record<string, PartialValue>;
      variant?: string;
    };

    if (candidate.type === 'effect') {
      throw new Error(
        `effect_backend_unavailable: section "${candidate.name ?? '(unnamed)'}" must be resolved before composition`
      );
    }

    if (candidate.type !== 'partial') return;
    const ref = typeof candidate.ref === 'string' ? candidate.ref.trim() : '';
    const partial = registry.get(ref) as PartialLike | undefined;

    check(partial?.sections ?? candidate.sections, variablesOf(partial, candidate));
  }

  check(template.sections);

  return descriptor;
}
