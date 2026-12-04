// The builder page's "Create my video" gate takes the same rule as the scene strip: an optional clip the viewer
// did not film is left out, not missing.
import { describe, expect, it } from 'vitest';
import { APP_TEMPLATES_BY_ID } from '@leclap/creative-kit';
import { templateService, type Template } from '@/services/templateService';
import { TEMPLATE_INPUTS_SECTION } from '@/services/template-inputs';
import { inputStepsComplete } from './input-steps';

const fastCurious = {
  id: 'fast-curious',
  descriptor: APP_TEMPLATES_BY_ID['fast-curious']?.descriptor,
} as unknown as Template;

const steps = [
  { kind: 'template' },
  ...templateService.orderedInputSections(fastCurious.descriptor).map((section) => ({ kind: section.kind, section })),
  { kind: 'process' },
];

const clip = new File(['x'], 'clip.mp4');

// Every field of the template's own form scenes answered (the toggles keep their defaults).
const firstForm = (): Record<string, string> =>
  Object.fromEntries(
    templateService
      .orderedInputSections(fastCurious.descriptor)
      .filter((section) => section.kind === 'form' && section.name !== TEMPLATE_INPUTS_SECTION)
      .flatMap((section) => templateService.extractFormFieldsForSection(fastCurious.descriptor, section.name))
      .map((field) => [field.name, 'Ada'])
  );
const formData = firstForm();

describe('inputStepsComplete', () => {
  it('is ready with every required clip filmed and the optional one not', () => {
    expect(inputStepsComplete(fastCurious, steps, { clipsBySection: { video_1: clip, video_2: clip }, formData })).toBe(
      true
    );
  });

  it('is ready with the optional clip filmed too', () => {
    expect(
      inputStepsComplete(fastCurious, steps, {
        clipsBySection: { video_1: clip, video_2: clip, video_3: clip },
        formData,
      })
    ).toBe(true);
  });

  it('is not ready while the form is empty', () => {
    expect(
      inputStepsComplete(fastCurious, steps, { clipsBySection: { video_1: clip, video_2: clip }, formData: {} })
    ).toBe(false);
  });

  it('is not ready while a required clip is missing', () => {
    expect(inputStepsComplete(fastCurious, steps, { clipsBySection: { video_1: clip }, formData })).toBe(false);
  });

  it('is not ready without a template', () => {
    expect(inputStepsComplete(null, steps, { clipsBySection: {}, formData })).toBe(false);
  });
});
