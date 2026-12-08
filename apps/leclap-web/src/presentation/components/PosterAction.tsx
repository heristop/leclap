import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { coreCompilationService, type CompilationResult } from '@/application/usecases/coreCompilationService';
import { footerDropped, posterFailureKey } from '@/application/usecases/poster-failure';
import { anchorDownload } from '@/lib/anchor-download';
import { logger } from '@/lib/logger';
import { Check, Image, Loader2 } from '@/presentation/components/icons';
import { Button } from '@/presentation/components/ui';

type PosterState = 'idle' | 'busy' | 'saved' | 'failed';

// How long the "Poster saved" confirmation holds on the button before it resets.
const CONFIRM_MS = 2500;

const LABEL: Record<PosterState, string> = {
  idle: 'export.actions.poster',
  busy: 'export.actions.posterBusy',
  saved: 'export.actions.posterSaved',
  failed: 'export.actions.poster',
};

// What the poster is saved as: the video's name with the WebP extension.
const posterFileName = (videoFileName: string): string => `${videoFileName.replace(/\.[^./]+$/, '')}.webp`;

const PosterIcon = ({ busy, saved }: { busy: boolean; saved: boolean }) => {
  if (busy) return <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" />;

  if (saved) return <Check aria-hidden className="pop-in" />;

  return <Image aria-hidden />;
};

// A quiet action under Download: saves the WebP still of the export (the moment and footer its template sets).
// It draws on demand, so a viewer who never asks pays nothing; a failure keeps the video untouched and says so.
export const PosterAction = ({ processedVideo, fileName }: { processedVideo: CompilationResult; fileName: string }) => {
  const { t } = useTranslation('process');
  const [state, setState] = useState<PosterState>('idle');
  const [failure, setFailure] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;

    // The same array for the component's life: pushes land here.
    const pending = timers.current;

    return () => {
      alive.current = false;

      for (const timer of pending) window.clearTimeout(timer);
    };
  }, []);

  const later = (task: () => void) => {
    timers.current.push(window.setTimeout(task, CONFIRM_MS));
  };

  const save = async () => {
    setFailure(null);
    setNote(null);

    try {
      const poster = await coreCompilationService.renderPoster(processedVideo, fileName);

      if (!alive.current) return;

      const url = URL.createObjectURL(poster.blob);

      anchorDownload(url, posterFileName(fileName));
      // The click has handed the blob to the browser; the URL can go once the download has begun.
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, CONFIRM_MS);

      for (const warning of poster.warnings) logger.warn('Poster:', warning);

      if (footerDropped(poster.warnings)) setNote(t('export.posterNotes.noFooter'));

      setState('saved');
      later(() => {
        setState('idle');
      });
    } catch (error) {
      logger.error('Poster failed:', error);

      if (!alive.current) return;

      setFailure(t(posterFailureKey(error)));
      setState('failed');
    }
  };

  const handleSave = () => {
    setState('busy');
    save().catch(() => null);
  };

  const busy = state === 'busy';
  const saved = state === 'saved';
  const label = t(LABEL[state]);

  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        size="sm"
        onClick={handleSave}
        disabled={busy}
        aria-busy={busy}
        aria-describedby={failure ? 'poster-error' : undefined}
        className="w-full [&_svg]:size-4"
      >
        <PosterIcon busy={busy} saved={saved} />
        <span>{label}</span>
      </Button>
      {/* The label change is not announced on its own; this is. */}
      <span className="sr-only" role="status" aria-live="polite">
        {saved ? label : null}
      </span>
      {note && <p className="text-xs text-pretty text-muted-foreground">{note}</p>}
      {failure && (
        <p id="poster-error" role="alert" className="text-xs text-pretty text-error">
          {failure}
        </p>
      )}
    </div>
  );
};
