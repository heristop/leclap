import type { PartialValue } from '@leclap/creative-kit/partials';

/** The defaults of a partial a text field can edit; typed ones (number, boolean, list, object, null) have no field. */
export function partialTextVariables(variables: Record<string, PartialValue> | undefined): Array<[string, string]> {
  return Object.entries(variables ?? {}).flatMap(([name, value]): Array<[string, string]> =>
    typeof value === 'string' ? [[name, value]] : []
  );
}
