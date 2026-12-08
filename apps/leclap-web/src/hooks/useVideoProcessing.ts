import { useState, useRef, useOptimistic, startTransition } from 'react';
import {
  coreCompilationService,
  type CompilationConfig,
  type MediaChoices,
  type PosterSource,
} from '@/application/usecases/coreCompilationService';
import { classifyCompileFailure, type CompileFailure } from '@/application/usecases/compile-failure';
import { type Template } from '@/services/templateService';
import { type VideoEdit } from '@/domain/valueObjects/videoEdits';
import type { QualityTier } from 'ffmpeg-video-composer/src/core/encoding.ts';
import { logger } from '@/lib/logger';
import { haptic } from '@/lib/haptics';
import { resolveToggleAnswers } from '@leclap/creative-kit/editor';
import { renderFields } from '@/application/usecases/compile-config-overrides';
import { materializeTemplatePartials } from '@/services/templatePartialService';
import type { TemplateDescriptor } from 'ffmpeg-video-composer/src/core/types.d.ts';

export type { MediaChoices };

interface ProcessingProgress {
  stage: string;
  percentage: number;
  currentStep: string;
  totalSteps: number;
  currentStepIndex: number;
  estimatedTimeRemaining?: number;
}

interface ProcessingState {
  isProcessing: boolean;
  progress: ProcessingProgress;
  processedVideo: ProcessedVideo | null;
  error: CompileFailure | null;
}

export interface ProcessedVideo {
  blob: Blob;
  url: string;
  size: number;
  duration?: number;
  poster?: PosterSource;
}

const initialProgress: ProcessingProgress = {
  stage: '',
  percentage: 0,
  currentStep: '',
  totalSteps: 0,
  currentStepIndex: 0,
};

const initialState: ProcessingState = {
  isProcessing: false,
  progress: initialProgress,
  processedVideo: null,
  error: null,
};

type SetState = React.Dispatch<React.SetStateAction<ProcessingState>>;
type SetOptimistic = (update: Partial<ProcessingState>) => void;

function computeEstimatedTimeRemaining(elapsed: number, percentage: number): number | undefined {
  return percentage > 0 ? Math.round((elapsed / percentage) * (100 - percentage)) : undefined;
}

function clipNames(descriptor: TemplateDescriptor): string[] {
  return ((descriptor.sections ?? []) as Array<{ name: string; type: string }>)
    .filter((s) => s.type === 'project_video')
    .map((s) => s.name);
}

// The project_video sections the render keeps, in order: the descriptor expanded with the answers exactly as
// coreCompilationService expands it, so every `$when` the engine applies (toggle, inverse, enum, several tests)
// drops its clip here too. coreCompilationService stores each clip under these names, by position. A template
// that does not expand fails the render anyway, which reports it; until then the authored order stands.
function keptClipNames(descriptor: TemplateDescriptor, answers: Record<string, string>): string[] {
  try {
    return clipNames(materializeTemplatePartials(descriptor, undefined, renderFields(descriptor, answers)));
  } catch {
    return clipNames(descriptor);
  }
}

function filmedOf(clipsBySection: Record<string, File>): Set<string> {
  return new Set(Object.keys(clipsBySection).filter((name) => Boolean(clipsBySection[name])));
}

/** The clips the render keeps that have no footage: any one of them blocks the render, so no clip shifts. */
export function missingClips(
  clipsBySection: Record<string, File>,
  templateWithFormData: Template & { formData?: Record<string, string> }
): string[] {
  const { descriptor, formData } = templateWithFormData;
  const filmed = filmedOf(clipsBySection);
  const answers = resolveToggleAnswers(descriptor, formData ?? {}, filmed);

  return keptClipNames(descriptor, answers).filter((name) => !filmed.has(name));
}

// An optional clip left unfilmed turns its toggle off, and the clips sent are one per kept project_video, in
// order, so they line up with the sections the render keeps.
export function buildCompilationConfig(
  clipsBySection: Record<string, File>,
  templateWithFormData: Template & { formData?: Record<string, string> },
  editsBySection?: Record<string, VideoEdit | undefined>,
  mediaChoices?: MediaChoices,
  qualityTier?: QualityTier
): CompilationConfig {
  const { formData, ...template } = templateWithFormData;
  // A toggle whose optional clips are all unfilmed is forced off.
  const answers = resolveToggleAnswers(template.descriptor, formData ?? {}, filmedOf(clipsBySection));
  const files = keptClipNames(template.descriptor, answers)
    .map((name) => clipsBySection[name])
    .filter((f): f is File => Boolean(f));

  return { template, formData: answers, files, videoEdits: editsBySection, mediaChoices, qualityTier };
}

function applyProgressUpdate(
  update: Partial<ProcessingProgress>,
  currentProgress: ProcessingProgress,
  elapsed: number,
  setState: SetState,
  setOptimisticState: SetOptimistic
) {
  const percentage = update.percentage ?? currentProgress.percentage;
  const progressUpdate: Partial<ProcessingProgress> = {
    ...update,
    estimatedTimeRemaining: computeEstimatedTimeRemaining(elapsed, percentage),
  };

  startTransition(() => {
    setOptimisticState({ progress: { ...currentProgress, ...progressUpdate } });
  });
  setState((prev) => ({ ...prev, progress: { ...prev.progress, ...progressUpdate } }));
}

function handleProcessingError(
  error: unknown,
  currentOptimisticProgress: ProcessingProgress,
  setState: SetState,
  setOptimisticState: SetOptimistic
) {
  logger.error('Video compilation error:', error);
  haptic('error');
  const failure = classifyCompileFailure(error);
  setState((prev) => ({
    ...prev,
    error: failure,
    isProcessing: false,
    progress: { ...prev.progress, stage: 'Error' },
  }));
  startTransition(() => {
    setOptimisticState({
      isProcessing: false,
      error: failure,
      progress: { ...currentOptimisticProgress, stage: 'Error' },
    });
  });
}

export const useVideoProcessing = () => {
  const [state, setState] = useState<ProcessingState>(initialState);

  const [optimisticState, setOptimisticState] = useOptimistic(
    state,
    (currentState, optimisticUpdate: Partial<ProcessingState>) => ({
      ...currentState,
      ...optimisticUpdate,
      progress: { ...currentState.progress, ...optimisticUpdate.progress },
    })
  );

  // Each render gets a ticket; Stop, or a newer render, voids it. The engine only halts at a segment
  // boundary, so a voided render can still report progress, finish or fail well after the viewer moved
  // on, and none of that may land on the screen.
  const ticket = useRef(0);
  const inFlight = useRef(false);
  const startTime = useRef<number>(0);

  // Take a ticket for a new render; the check it hands back says whether that ticket still holds.
  const takeTicket = () => {
    ticket.current += 1;
    const run = ticket.current;
    inFlight.current = true;

    return () => run === ticket.current;
  };

  const updateProgress = (update: Partial<ProcessingProgress>) => {
    applyProgressUpdate(update, optimisticState.progress, Date.now() - startTime.current, setState, setOptimisticState);
  };

  const processVideo = async (
    clipsBySection: Record<string, File>,
    templateWithFormData: Template & { formData?: Record<string, string> },
    editsBySection?: Record<string, VideoEdit | undefined>,
    mediaChoices?: MediaChoices,
    qualityTier?: QualityTier
  ) => {
    // Only the `project_video` sections the render keeps consume an uploaded clip: color/text-only templates
    // (e.g. the premium title/quote cards) and optional clips left out render with no upload. A kept clip
    // without footage stops here rather than shifting the clips after it onto the wrong sections.
    const missing = missingClips(clipsBySection, templateWithFormData);

    if (missing.length > 0) {
      setState((prev) => ({ ...prev, error: { kind: 'missingClip', detail: '' } }));

      return;
    }

    const compilationConfig = buildCompilationConfig(
      clipsBySection,
      templateWithFormData,
      editsBySection,
      mediaChoices,
      qualityTier
    );

    startTransition(() => {
      setOptimisticState({
        isProcessing: true,
        progress: {
          stage: 'Initializing',
          percentage: 0,
          currentStep: 'Preparing',
          totalSteps: 6,
          currentStepIndex: 0,
        },
      });
    });

    setState((prev) => ({ ...prev, isProcessing: true, error: null, processedVideo: null }));
    const isCurrent = takeTicket();
    startTime.current = Date.now();

    try {
      const result = await coreCompilationService.compileVideo(compilationConfig, (update) => {
        if (isCurrent()) updateProgress(update);
      });

      if (!isCurrent()) {
        URL.revokeObjectURL(result.url);

        return;
      }
      setState((prev) => ({ ...prev, processedVideo: result, isProcessing: false }));
      haptic('success');
    } catch (error) {
      // A stopped render rejects too: cancelProcessing() already reset to a clean, restartable state,
      // so surfacing it as an error would be misleading.
      if (!isCurrent()) {
        return;
      }
      handleProcessingError(error, optimisticState.progress, setState, setOptimisticState);
    } finally {
      if (isCurrent()) inFlight.current = false;
    }
  };

  const cancelProcessing = () => {
    if (!inFlight.current) {
      return;
    }
    ticket.current += 1;
    inFlight.current = false;
    // The engine halts at its next segment boundary; the voided ticket keeps whatever it still says off
    // the screen.
    coreCompilationService.cancel();
    haptic('warning');
    // Reset to the ready state (no error) so the user can immediately restart compilation.
    const reset = { isProcessing: false, error: null, progress: initialProgress };
    startTransition(() => {
      setOptimisticState(reset);
    });
    setState((prev) => ({ ...prev, ...reset }));
  };

  const clearResults = () => {
    if (optimisticState.processedVideo) {
      URL.revokeObjectURL(optimisticState.processedVideo.url);
    }
    const clearedState = { processedVideo: null, error: null, progress: initialProgress };
    startTransition(() => {
      setOptimisticState(clearedState);
    });
    setState((prev) => ({ ...prev, ...clearedState }));
  };

  return {
    isProcessing: optimisticState.isProcessing,
    // Progress is real streamed data (not an optimistic guess), so read it from
    // the canonical state — this guarantees a re-render/repaint on every update
    // instead of relying on the transient optimistic layer.
    progress: state.progress,
    processedVideo: optimisticState.processedVideo,
    error: optimisticState.error,
    processVideo,
    cancelProcessing,
    clearResults,
    isFFmpegReady: true, // Core compilation service handles all initialization internally
  };
};
