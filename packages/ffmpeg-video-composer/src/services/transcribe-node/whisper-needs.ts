// Which Whisper passes a template still asks for, read before any slow work: the captions and the hesitation cuts that
// are not pinned yet. Whether a pin still fits its clip is only known once the clip is read (transcript_stale,
// fillers_stale), so a template whose pins went stale can need more than this says.

import { transcribeTargets } from '@/core/captions/transcribe-requests';
import { transcriptRecords } from '@/core/captions/transcript-pin';
import { fillerRecords } from '@/core/footage/filler-pin';
import { FILLER_DEFAULTS } from '@/core/footage/keep-ranges';
import type { TranscribeModelName } from '../../schemas/transcribe.schemas';
import type { WhisperNeed } from './whisper-gap';
import { DEFAULT_WHISPER_MODEL } from './whisper-models';

export interface TemplateWhisperNeed extends WhisperNeed {
  /** The template renders without it: the hesitations stay in. Captions have no other source. */
  optional: boolean;
}

export interface WhisperNeedsOptions {
  /** Only these sections. */
  sections?: readonly string[];
  /** Pinned sections are done again. */
  force?: boolean;
  /** The model of every pass, over the template's own. */
  model?: TranscribeModelName;
}

interface LooseSection {
  name?: string;
  options?: { trimSilence?: unknown };
}

function fillerModel(section: LooseSection | undefined): TranscribeModelName | undefined {
  const trim = section?.options?.trimSilence as { fillers?: { model?: TranscribeModelName } } | true | null | undefined;

  if (typeof trim !== 'object' || !trim?.fillers) return undefined;

  return trim.fillers.model ?? FILLER_DEFAULTS.model;
}

/** The Whisper passes a render, or `leclap transcribe`, of this template runs; one entry per kind and model. */
export function whisperNeeds(
  descriptor: { sections?: LooseSection[] },
  { sections, force = false, model }: WhisperNeedsOptions = {}
): TemplateWhisperNeed[] {
  function selected(name: string | undefined): boolean {
    return !sections || (name !== undefined && sections.includes(name));
  }

  const all = descriptor.sections ?? [];
  const pins = fillerRecords(descriptor);
  const cuts = all
    .filter(({ name }) => selected(name) && (force || !Object.hasOwn(pins, name ?? '')))
    .map(fillerModel)
    .filter((own) => own !== undefined);
  const requests = transcribeTargets(descriptor)
    .filter(({ name }) => selected(name))
    // Captions that name no model reuse the pass of the hesitations of their clip.
    .map(({ request, sourceIndex }) => request.model ?? fillerModel(all[sourceIndex]));
  const again = force ? Object.keys(transcriptRecords(descriptor)).filter(selected) : [];
  const captions = [...requests.map((own) => own ?? DEFAULT_WHISPER_MODEL), ...again.map(() => DEFAULT_WHISPER_MODEL)];

  return [
    ...[...new Set(cuts.map((own) => model ?? own))].map((own) => ({ model: own, words: true, optional: true })),
    ...[...new Set(captions.map((own) => model ?? own))].map((own) => ({ model: own, optional: false })),
  ];
}
