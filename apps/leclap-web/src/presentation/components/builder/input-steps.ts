// Whether the builder page's input steps (forms and clips) are all done, so the render can start. The rule is
// the scene strip's (sceneStatus.sectionComplete): an optional clip left unfilmed is left out, not missing.
import type { Template, InputSection } from '@/services/templateService';
import { sectionComplete, type CompletionModel } from './sceneStatus';

export interface InputStep {
  kind: string;
  section?: InputSection;
}

export const inputStepsComplete = (template: Template | null, steps: InputStep[], model: CompletionModel): boolean => {
  if (!template) return false;

  return steps.every((step) => !step.section || sectionComplete(template, step.section, model));
};
