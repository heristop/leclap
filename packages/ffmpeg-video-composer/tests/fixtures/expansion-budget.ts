import { expect } from 'vitest';
import { MAX_EXPANDED_TEXT, MAX_VISITED_NODES, type VariableBudget } from '@/core/partial-budget';
import { inNewRequestBudget, requestBudget } from '@/core/request-budget';

/** A hang guard only: a slow coverage runner takes several times longer than a laptop, never this long. */
export const HANG_GUARD_MS = 20_000;
/** The test timeout that lets the hang guard fire first. */
export const BUDGET_TEST_TIMEOUT = 30_000;

/** Run `work` as one request and hand back the budget it charged, whether it returned or threw. */
export function chargedBy(work: () => unknown): VariableBudget {
  return inNewRequestBudget(() => {
    const budget = requestBudget();

    try {
      work();
    } catch {
      // The refusal is asserted by the caller; the budget is what this reads.
    }

    return budget;
  });
}

/**
 * The refusal came at the ceiling, before the text was built: the write that crossed it is the last one charged,
 * so the count ends within one write (`oneWrite` characters) of the ceiling, and the nodes the fills visited stay
 * under their own cap. That is work done, the same on any machine; the clock only guards against a hang.
 */
export function expectStoppedAtCeiling(budget: VariableBudget, oneWrite: number, started: number): void {
  expect(budget.text).toBeGreaterThan(MAX_EXPANDED_TEXT);
  expect(budget.text).toBeLessThanOrEqual(MAX_EXPANDED_TEXT + oneWrite);
  expect(budget.visited).toBeLessThanOrEqual(MAX_VISITED_NODES);
  expect(Date.now() - started).toBeLessThan(HANG_GUARD_MS);
}
