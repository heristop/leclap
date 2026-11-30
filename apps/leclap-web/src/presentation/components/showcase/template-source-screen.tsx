import { startTransition, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Check, ChevronDown, Copy, FileCode } from '@/presentation/components/icons';
import { CodeLines } from '@/presentation/components/home/code-block';
import { sourcePreview, splitSourcePath } from './template-source.logic';
import './template-source.css';

type CopyState = 'idle' | 'copied' | 'failed';

// A long file's line numbers run to three or four digits; the gutter widens so they never spill into the margin.
const GUTTER_BY_DIGITS: Record<number, string | undefined> = {
  3: 'w-[calc(3ch+1rem)] sm:w-[calc(3ch+1rem)]',
  4: 'w-[calc(4ch+1rem)] sm:w-[calc(4ch+1rem)]',
};

const COPIED_FOR_MS = 2000;

/** Copies `text`, then reports how it went for a moment before the button reads "Copy" again. */
function useCopy(text: string | undefined) {
  const resetTimer = useRef<number | undefined>(undefined);
  const [copyState, setCopyState] = useState<CopyState>('idle');

  useEffect(
    () => () => {
      window.clearTimeout(resetTimer.current);
    },
    []
  );

  const settle = (state: CopyState) => {
    setCopyState(state);
    window.clearTimeout(resetTimer.current);
    resetTimer.current = window.setTimeout(() => {
      setCopyState('idle');
    }, COPIED_FOR_MS);
  };

  const copy = () => {
    if (text === undefined) return;

    try {
      navigator.clipboard.writeText(text).then(
        () => {
          settle('copied');
        },
        () => {
          settle('failed');
        }
      );
    } catch {
      settle('failed');
    }
  };

  return { copyState, copy };
}

/** The title bar: the file name whole beside its folders (which give way first), the line count, the copy action. */
function SourceBar({ path, text, total }: { path: string; text?: string; total: number }) {
  const { t } = useTranslation('showcase');
  const { copyState, copy } = useCopy(text);
  const { folder, file } = splitSourcePath(path);
  const copied = copyState === 'copied';

  return (
    <>
      <figcaption className="flex h-12 items-center gap-2.5 border-b border-player-fg/10 pl-4 pr-1.5 sm:pl-5">
        <FileCode aria-hidden="true" className="size-3.5 shrink-0 text-brand-300" />
        <span title={path} className="flex min-w-0 items-baseline font-mono text-xs">
          <span className="min-w-0 truncate text-player-fg/45">{folder}</span>
          <span className="shrink-0 text-player-fg/90">{file}</span>
        </span>
        {text !== undefined && (
          <span className="ml-auto hidden shrink-0 font-mono text-xs tabular-nums text-player-fg/45 @[22rem]:inline">
            {t('lineCount', { count: total })}
          </span>
        )}
        <button
          type="button"
          onClick={copy}
          disabled={text === undefined}
          className={cn(
            'template-source-copy relative ml-auto inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-medium text-player-fg/80 transition-colors duration-150 hover:bg-player-fg/10 hover:text-player-fg focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-300 disabled:cursor-default disabled:opacity-40 @[22rem]:ml-0',
            "before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-['']"
          )}
        >
          {copied ? (
            <Check aria-hidden="true" key="copied" className="template-source-tick size-4 text-brand-300" />
          ) : (
            <Copy aria-hidden="true" key="copy" className="size-4" />
          )}
          {copied ? t('copied') : t('copyJson')}
        </button>
      </figcaption>
      <p role="status" className={copyState === 'failed' ? 'template-source-alert' : 'sr-only'}>
        {{ idle: '', copied: t('copied'), failed: t('copyError') }[copyState]}
      </p>
    </>
  );
}

/** The numbered lines, folded to the template's head until the reader unfolds them into their own scroll area. */
function SourceCode({
  file,
  text,
  previewLines,
  scrollClassName,
  foldClassName,
}: {
  file: string;
  text: string;
  previewLines: number;
  scrollClassName: string;
  foldClassName: string;
}) {
  const { t } = useTranslation('showcase');
  const regionId = useId();
  const regionRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const preview = sourcePreview(text, previewLines);
  const folded = preview.hidden > 0 && !expanded;
  const label = t('sourceLabel', { file });

  const toggle = () => {
    // A long template mounts its lines as a transition, so the press answers before they are all laid out.
    if (!expanded) {
      startTransition(() => {
        setExpanded(true);
      });

      return;
    }

    // Folding back returns to the head of the file and keeps the button where the reader's eye is.
    setExpanded(false);
    regionRef.current?.scrollTo({ top: 0 });
    requestAnimationFrame(() => {
      footerRef.current?.scrollIntoView({ block: 'nearest' });
    });
  };

  return (
    <>
      <div className="relative">
        <div
          ref={regionRef}
          id={regionId}
          role="region"
          aria-label={label}
          tabIndex={folded ? undefined : 0}
          className={cn(
            'template-source-scroll overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-300',
            folded ? cn('overflow-hidden', foldClassName) : cn('overflow-y-auto', scrollClassName)
          )}
        >
          <CodeLines
            code={folded ? preview.code : text.replace(/\n$/, '')}
            language="json"
            ariaLabel={label}
            numbered
            gutterClassName={GUTTER_BY_DIGITS[String(preview.total).length]}
            lineProps={(index) =>
              expanded && index >= previewLines ? { className: 'template-source-line-in' } : undefined
            }
            className="py-4"
          />
        </div>
        {folded && (
          <div
            aria-hidden="true"
            className="template-source-fade pointer-events-none absolute inset-x-0 bottom-0 h-20"
          />
        )}
      </div>
      {preview.hidden > 0 && (
        <div ref={footerRef} className="border-t border-player-fg/10">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={regionId}
            onClick={toggle}
            className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 text-[0.8125rem] font-medium text-player-fg/75 transition-colors duration-150 hover:bg-player-fg/[0.06] hover:text-player-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-300"
          >
            {expanded ? t('showFewerLines') : t('showAllLines', { total: preview.total })}
            <ChevronDown
              aria-hidden="true"
              className={cn('size-4 transition-transform duration-200', expanded && 'rotate-180')}
            />
          </button>
        </div>
      )}
    </>
  );
}

/**
 * A sample's JSON template as a screen, the same object as the landing's code cards (home/code-block.tsx): the
 * theme-constant player ink in both themes, a title bar with the file and the copy action, numbered and coloured
 * lines that wrap under their own indent instead of scrolling sideways. A long template opens on its head, light
 * to mount, and unfolds into its own scroll area on demand. Without `text` the body shows `children`: the loading
 * line, or the error and its retry.
 */
export function TemplateSourceScreen({
  path,
  text,
  previewLines = 18,
  scrollClassName = 'max-h-[min(34rem,65dvh)]',
  foldClassName = 'max-h-[20rem]',
  className,
  children,
}: {
  path: string;
  text?: string;
  /** How many lines a long template shows before it is unfolded. */
  previewLines?: number;
  /** The unfolded template's scroll height. */
  scrollClassName?: string;
  /** The folded template's height: its first lines may wrap into many more on a narrow screen. */
  foldClassName?: string;
  className?: string;
  children?: ReactNode;
}) {
  const total = text === undefined ? 0 : sourcePreview(text, previewLines).total;

  return (
    <figure
      className={cn(
        'template-source @container relative min-w-0 overflow-hidden rounded-2xl bg-player-ink text-player-fg shadow-lg shadow-brand-900/10 ring-1 ring-foreground/10',
        className
      )}
    >
      <SourceBar path={path} text={text} total={total} />
      {text === undefined ? (
        <div className="grid min-h-40 place-items-center px-5 py-8 text-center text-sm text-player-fg/70">
          {children}
        </div>
      ) : (
        <SourceCode
          file={splitSourcePath(path).file}
          text={text}
          previewLines={previewLines}
          scrollClassName={scrollClassName}
          foldClassName={foldClassName}
        />
      )}
    </figure>
  );
}
