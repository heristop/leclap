import { AsyncLocalStorage } from 'node:async_hooks';
import { setBudgetScope } from '../core/request-budget';
import type { VariableBudget } from '../core/partial-budget';

// Node: a request's budget follows its async work (core/request-budget.ts), so an MCP tool call, a CLI command
// or a compile keeps one budget across awaits, and concurrent requests never share one.
const store = new AsyncLocalStorage<VariableBudget>();

setBudgetScope({
  current: () => store.getStore(),
  run: (budget, work) => store.run(budget, work),
});

export { inNewRequestBudget, inRequestBudget } from '../core/request-budget';
