import type { EditorSection } from './model';

/** The patch that points a partial section at another partial. */
export function partialRefPatch(ref: string): Partial<Extract<EditorSection, { kind: 'partial' }>> {
  // The typed variables and the variant carried through belonged to the old partial.
  return { ref, typedVariables: undefined, variant: undefined };
}
