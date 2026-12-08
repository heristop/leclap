import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { coreCompilationService, type CompilationResult } from '@/application/usecases/coreCompilationService';
import { posterFailureKey } from '@/application/usecases/poster-failure';
import { anchorDownload } from '@/lib/anchor-download';
import { logger } from '@/lib/logger';
import { Check, Image, Loader2 } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';

type PosterState = 'idle' | 'busy' | 'saved' | 'failed';

// How long the "Poster saved" confirmation holds on the button before it resets.
const CONFIRM_MS = 2500;

// What the poster is saved as: the video's name with the WebP extension.
const LABEL: Record<PosterState, string> = {
  idle: 'export.actions.poster',
  busy: 'export.actions.posterBusy',
  saved: 'export.actions.posterSaved',
  failed: 'export.actions.poster',
};

const posterFileName = (videoFileName: string): string => `${videoFileName.replace(/\.[^./]+$/, '')}.webp`;

const PosterIcon = ({ busy, saved }: { busy: boolean; saved: boolean }) => {
  if (busy) return <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" />;

  if (saved) return <Check aria-hidden className="pop-in" />;

  return <Image aria-hidden />;
};

// The secondary action under Download: saves the WebP still of the export (the moment and footer its template
// sets). It draws on demand, so a viewer who never asks pays nothing; failure keeps the video untouched and says so.
export const PosterAction = ({ processedVideo, fileName }: { processedVideo: CompilationResult; fileName: string }) => {
  const { t } = useTranslation('process');
  const [state, setState] = useState<PosterState>('idle');
  const [failure, setFailure] = useState<string | null>(null);
  const resetTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    },
    []
  );

  const handleSave = () => {
    setState('busy');
    save().catch(() => null);
  };

  const save = async () => {
    setFailure(null);

    try {
      const poster = await coreCompilationService.renderPoster(processedVideo, fileName);
      const url = URL.createObjectURL(poster.blob);

      anchorDownload(url, posterFileName(fileName));
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, CONFIRM_MS);
      setState('saved');
      resetTimer.current = window.setTimeout(() => {
        setState('idle');
      }, CONFIRM_MS);
    } catch (error) {
      logger.error('Poster failed:', error);
      setFailure(t(posterFailureKey(error)));
      setState('failed');
    }
  };

  const busy = state === 'busy';
  const saved = state === 'saved';
  const label = t(LABEL[state]);

  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        onClick={handleSave}
        disabled={busy}
        aria-busy={busy}
        aria-describedby={failure ? 'poster-error' : undefined}
        className="w-full [&_svg]:size-4"
      >
        <PosterIcon busy={busy} saved={saved} />
        <span>{label}</span>
      </Button>
      {/* The label change and a failure are announced here: the button text alone is not. */}
      <span className="sr-only" role="status" aria-live="polite">
        {saved ? label : null}
      </span>
      {failure && (
        <p id="poster-error" role="alert" className="text-xs text-pretty text-destructive">
          {failure}
        </p>
      )}
    </div>
  );
};
