import type { Resolution, ResolutionPlatform } from '@/core/resolution';
import { authoredFilterIssues } from '../../editor/utils/filter-allow-list';
import { engineOnlyFilterIssues } from '../../editor/utils/engine-only-filters';
import { formFieldBudgetErrors } from './form-field-budget';
import { resolutionIssues } from './resolution-issues';
import type { ValidationError } from './types';

/**
 * The errors validation adds after the schema and rules: form-field budgets (read on the expanded descriptor,
 * where the field contract still says which form fields are typed), engine-only filters, the resolution this
 * platform renders, and authored raw filters (read on the AUTHORED descriptor: bundled partials are engine content).
 */
export function budgetIssues(
  authored: unknown,
  expanded: unknown,
  options: {
    resolutionPlatform?: ResolutionPlatform;
    supportedResolutions?: readonly Resolution[];
    allowRawFilters?: boolean;
  }
): ValidationError[] {
  return [
    ...formFieldBudgetErrors(expanded),
    ...engineOnlyFilterIssues(authored),
    ...resolutionIssues(authored, options.resolutionPlatform, options.supportedResolutions),
    ...(options.allowRawFilters ? [] : authoredFilterIssues(authored)),
  ];
}
