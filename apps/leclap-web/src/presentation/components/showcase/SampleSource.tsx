import { useEffect, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, RefreshCw, ChevronDown } from '@/presentation/components/icons';
import { cn } from '@/lib/utils';
import { Button } from '@/presentation/components/ui/button';
import { mediaPath, type ShowcaseSample } from './catalog';
import { TemplateSourceScreen } from './template-source-screen';
import { useSectionSync } from './use-section-sync';

type SourceState = { text: string; direction?: string };

/** The screen's body until the template arrives: a loading line, or the error and its retry. */
function SourcePending({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const { t } = useTranslation('showcase');

  if (!failed) {
    return (
      <p role="status" className="animate-pulse motion-reduce:animate-none">
        {t('loadingSource')}
      </p>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <p role="alert">{t('sourceError')}</p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-[0.8125rem] font-medium text-player-fg ring-1 ring-player-fg/20 transition-colors hover:bg-player-fg/10 focus-visible:outline-2 focus-visible:outline-brand-300"
      >
        <RefreshCw size={16} aria-hidden="true" />
        {t('retrySource')}
      </button>
    </div>
  );
}

/** The creative direction behind a disclosure, above the code. */
function CreativeDirection({ direction, roomy }: { direction: string; roomy: boolean }) {
  const { t } = useTranslation('showcase');

  return (
    <details className={cn('group', !roomy && 'border-t border-divider pt-3')}>
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md text-base text-foreground focus-visible:outline-2 focus-visible:outline-brand-500">
        {t('creativeDirection')}
        <ChevronDown size={18} aria-hidden="true" className="transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <p className="pb-2 pt-2 text-base leading-relaxed text-muted-foreground">{direction}</p>
    </details>
  );
}

// The watch page's wide column opens on more lines and scrolls taller than the dialog's and the featured column's.
const SIZES = {
  roomy: { previewLines: 24, scrollClassName: 'max-h-[min(40rem,70dvh)]', foldClassName: 'max-h-[30rem]' },
  compact: { previewLines: 14, scrollClassName: 'max-h-[min(26rem,60dvh)]', foldClassName: 'max-h-[18rem]' },
};

/** The sample's published JSON and its creative direction, refetched on `retry`. */
function useTemplateSource(sample: ShowcaseSample) {
  const [source, setSource] = useState<SourceState>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(mediaPath(sample, 'json'), { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Source unavailable');
        const text = await response.text();
        const descriptor = JSON.parse(text) as { meta?: { creativeDirection?: string }; sections?: unknown[] };

        if (!Array.isArray(descriptor.sections)) throw new Error('Invalid source');

        if (!controller.signal.aborted) {
          setSource({ text, direction: descriptor.meta?.creativeDirection });
          setFailed(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });

    return () => {
      controller.abort();
    };
  }, [sample, attempt]);

  const retry = () => {
    setAttempt((value) => value + 1);
  };

  return { source, failed, retry };
}

/**
 * A sample's template, fetched from its published JSON: its creative direction behind a disclosure, then the
 * template itself on a code screen (template-source-screen.tsx). `roomy` is the watch page's wider column;
 * `download` adds the download link where nothing else on the page offers it.
 */
export function SampleSource({
  sample,
  roomy = false,
  download = true,
  followFilm,
}: {
  sample: ShowcaseSample;
  roomy?: boolean;
  download?: boolean;
  /** The element holding the sample's player: its film's section is lit in the source, and a press seeks to it. */
  followFilm?: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation('showcase');
  const { source, failed, retry } = useTemplateSource(sample);
  const sync = useSectionSync(source?.text, followFilm, sample.id);

  return (
    <div className="showcase-source flex min-w-0 flex-col gap-4">
      {source?.direction ? <CreativeDirection direction={source.direction} roomy={roomy} /> : null}
      <TemplateSourceScreen
        path={sample.source}
        text={source?.text}
        sync={sync}
        follows={followFilm !== undefined}
        {...SIZES[roomy ? 'roomy' : 'compact']}
      >
        <SourcePending failed={failed} onRetry={retry} />
      </TemplateSourceScreen>
      {download && source && (
        <Button asChild variant="outline" className="min-h-11 w-fit rounded-full">
          <a href={mediaPath(sample, 'json')} download={`${sample.id}.json`}>
            <Download size={17} aria-hidden="true" />
            {t('downloadJson')}
          </a>
        </Button>
      )}
    </div>
  );
}
