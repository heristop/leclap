import { COMPARISON_FINDING, expandSectionsSafe, retimeComparisons } from '@/core/expand-sections';
import { declaresFields } from '@/core/fields/declared';
import { fillScope } from '@/core/fields/scopes';
import { PartialError } from '@/core/partial-error';
import type { VariableBudget } from '@/core/partial-budget';
import type { ValidationError } from './types';

type Raw = Record<string, unknown>;

type Expanded =
  | { ok: false; error: ValidationError }
  /** `expanded`: the partials and repeats expanded; `data`: that with the project filled in; `comparison`: findings. */
  | { ok: true; expanded: unknown; data: unknown; comparison: ValidationError[] };

// The build fills `{{ project.* }}` from ProjectConfig.project after the repeats expand and before the declared
// fields (director/prepare-build.ts); validation runs the same pass there, so a typed slot is judged on the
// value the build draws. A no-op without a project.
function fillProject(data: unknown, project: Raw | undefined, budget: VariableBudget): unknown {
  return project === undefined ? data : fillScope(data, 'project', project, undefined, budget);
}

function asFinding(error: PartialError): ValidationError {
  const { path, message, code, hint } = error;

  return { path: path || 'project', message, code, ...(hint && { hint }) };
}

/** Partials, repeats and scopes expanded, then the project filled, as the build does before the field pass. */
export function expandForValidation(
  templateData: unknown,
  scope: { fields?: Raw; project?: Raw },
  budget: VariableBudget
): Expanded {
  const expansion = expandSectionsSafe(templateData, scope.fields, { project: scope.project, budget });

  if (!expansion.ok) return { ok: false, error: expansion.error };

  // The comparison findings depend on the render's values (a `repeat` over the viewports makes the sections),
  // so they are reported with the values; the motion lint reports those it finds without them, and a surface
  // that shows both lists de-duplicates by code and path.
  const comparison = (expansion.warnings ?? [])
    .filter((found) => found.code.startsWith(COMPARISON_FINDING))
    .map((found): ValidationError => ({ ...found }));

  try {
    const data = fillProject(expansion.data, scope.project, budget);

    return { ok: true, expanded: expansion.data, data, comparison };
  } catch (error) {
    if (!(error instanceof PartialError)) throw error;

    return { ok: false, error: asFinding(error) };
  }
}

/**
 * The comparison pass run again on the descriptor the field pass fills (core/expand-sections.ts retimeComparisons),
 * as the build does. Its new findings are kept only with the render's values: the fields given, or no declared
 * field at all (the project alone filled it). On probed stand-ins they would describe a layout nobody renders.
 */
export function retimedForValidation(reported: readonly ValidationError[], fields: unknown, data: unknown) {
  const findings: ValidationError[] = [];
  const withValues = fields !== undefined || !declaresFields(data);

  return {
    findings,
    apply(filled: unknown): unknown {
      const retimed = retimeComparisons(filled, undefined, reported);

      if (withValues) findings.push(...retimed.findings.map((found): ValidationError => ({ ...found })));

      return retimed.descriptor;
    },
  };
}
