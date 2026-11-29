import { variableBudget, withinBudget, type VariableBudget } from './partial-budget';
import type { PartialError } from './partial-error';

// The request a budget belongs to: a validation, a render, a CLI command, an MCP tool call. Every pass that
// expands or fills the template (repeat, prefill, partials, merged scopes, project, fields, and the advisories,
// label-fit, glyph check and snapshots that expand again) reads the budget of the request it runs in, so the
// work of one request is bounded once, however many passes it runs.
//
// The default scope is synchronous: it holds for the synchronous part of the work. The Node entry installs one
// that follows async calls (AsyncLocalStorage), so an MCP tool call or a CLI command keeps its budget across
// awaits. The browser and React Native entries keep the synchronous scope, so there each pass of a request is
// bounded on its own. Outside any request, each call gets a budget of its own.

export interface BudgetScope {
  current(): VariableBudget | undefined;
  run<T>(budget: VariableBudget, work: () => T): T;
}

function syncScope(): BudgetScope {
  let active: VariableBudget | undefined;

  return {
    current: () => active,
    run<T>(budget: VariableBudget, work: () => T): T {
      const previous = active;

      active = budget;

      try {
        return work();
      } finally {
        active = previous;
      }
    },
  };
}

let scope: BudgetScope = syncScope();

/** Install how a request's budget follows its work (the Node entry: AsyncLocalStorage). */
export function setBudgetScope(next: BudgetScope): void {
  scope = next;
}

/** The budget of the request this runs in, or a budget of its own outside any request. */
export function requestBudget(): VariableBudget {
  return scope.current() ?? variableBudget();
}

/** Run `work` in the current request, or open one for it. Library calls that loop over passes use this. */
export function inRequestBudget<T>(work: () => T): T {
  const current = scope.current();

  return current === undefined ? scope.run(variableBudget(), work) : work();
}

/** Run `work` as a request of its own: a CLI command, an MCP tool call, `compile()`, a watch pass. */
export function inNewRequestBudget<T>(work: () => T): T {
  return scope.run(variableBudget(), work);
}

/** `work` in the current request (or one of its own), or the PartialError it was refused with. */
export function withinRequest<T>(work: () => T): T | PartialError {
  return inRequestBudget(() => withinBudget(work));
}
