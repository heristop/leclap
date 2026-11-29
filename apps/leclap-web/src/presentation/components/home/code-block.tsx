import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import {
  splitIndent,
  tokenizeJsonLine,
  tokenizeShellLine,
  type CodeToken,
  type CodeTokenType,
  type ExcerptMark,
} from './code-tokens.logic';

// Code on the landing is a screen, like the films: it sits on the theme-constant player ink in both themes, so
// the brand's light tints colour it the same way on the lavender page and the near-black one. Keys take the
// lavender, strings the rose, numbers and literals the pastel yellow; punctuation steps back.
const TOKEN_CLASS: Record<CodeTokenType, string> = {
  key: 'text-brand-300',
  string: 'text-secondary-300',
  number: 'text-accent-400',
  literal: 'text-accent-400',
  punct: 'text-player-fg/60',
  space: '',
  command: 'font-semibold text-secondary-300',
  flag: 'text-brand-300',
  arg: 'text-player-fg/90',
};

// A marked line is faintly tinted at rest, so the mapping reads on a still page too, and lights up while the
// render is on the moment it drives. The reveal takes the rose, the title and the section length the lavender,
// the same pair the timeline beside them uses.
const MARK_CLASS: Record<Exclude<ExcerptMark, null>, string> = {
  section: 'bg-brand-400/[0.07] data-lit:bg-brand-400/22 data-lit:[&>[data-gutter]]:text-brand-300',
  text: 'bg-brand-400/[0.07] data-lit:bg-brand-400/22 data-lit:[&>[data-gutter]]:text-brand-300',
  reveal: 'bg-secondary-400/[0.07] data-lit:bg-secondary-400/20 data-lit:[&>[data-gutter]]:text-secondary-300',
};

const keepsWhole = ({ type, text }: CodeToken) => type !== 'space' && !(type === 'string' && text.includes(' '));

/** One line's text: its indent kept apart, so a wrapped line hangs under it, then its coloured tokens. */
const LineBody = ({ line, tokenize }: { line: string; tokenize: (line: string) => CodeToken[] }) => {
  const { indent, content } = splitIndent(line);

  return (
    <>
      <span className="shrink-0 whitespace-pre">{indent}</span>
      <span className="min-w-0 whitespace-pre-wrap">
        {tokenize(content).map((token, position) => (
          // A line breaks between tokens, never inside one: `--rerender` or `"ease-out-back"` stay whole. Only a
          // sentence (a string with spaces) may break between its words, or it would run past a phone's edge.
          <span key={position} className={cn(TOKEN_CLASS[token.type], keepsWhole(token) && 'whitespace-nowrap')}>
            {token.text}
          </span>
        ))}
      </span>
    </>
  );
};

/** Attributes for one line of an excerpt, `data-*` included. */
export type LineProps = HTMLAttributes<HTMLSpanElement> & { [key: `data-${string}`]: string | undefined };

/**
 * The lines of an excerpt, coloured by a small tokenizer (code-tokens.logic.ts). A long line wraps under its
 * own indent instead of scrolling, so nothing on the landing scrolls sideways. Never translated: it is what you
 * type.
 */
export const CodeLines = ({
  code,
  language,
  ariaLabel,
  marks,
  lit = [],
  numbered = false,
  lineProps,
  className,
}: {
  code: string;
  language: 'json' | 'shell';
  ariaLabel: string;
  /** What each line drives, for the excerpt beside its render. */
  marks?: readonly ExcerptMark[];
  /** The marks lit right now. */
  lit?: readonly ExcerptMark[];
  numbered?: boolean;
  /** Extra attributes for one line, such as the concept moment's per-line scroll window. */
  lineProps?: (index: number) => LineProps | undefined;
  className?: string;
}) => {
  const tokenize = language === 'json' ? tokenizeJsonLine : tokenizeShellLine;

  return (
    <pre
      aria-label={ariaLabel}
      className={cn(
        'font-mono text-[0.75rem] leading-[1.7] text-player-fg selection:bg-brand-500/45 sm:text-[0.8125rem]',
        className
      )}
    >
      <code className="grid">
        {code.split('\n').map((line, index) => {
          const mark = marks?.[index] ?? null;
          const extra = lineProps?.(index);

          return (
            <span
              // The lines of a fixed excerpt never reorder.
              key={index}
              data-lit={mark && lit.includes(mark) ? '' : undefined}
              {...extra}
              className={cn(
                'flex px-4 transition-colors duration-300 sm:px-5',
                mark && MARK_CLASS[mark],
                extra?.className
              )}
            >
              {numbered && (
                <span
                  aria-hidden="true"
                  data-gutter=""
                  className="w-6 shrink-0 pr-4 text-right tabular-nums text-player-fg/30 transition-colors duration-300 select-none sm:w-7"
                >
                  {index + 1}
                </span>
              )}
              {language === 'shell' && (
                <span aria-hidden="true" className="shrink-0 pr-2.5 text-player-fg/40 select-none">
                  $
                </span>
              )}
              <LineBody line={line} tokenize={tokenize} />
            </span>
          );
        })}
      </code>
    </pre>
  );
};

/**
 * Several excerpts of one shape in one pane, one showing at a time: the template beside its render, following it
 * from section to section. A line every excerpt shares is drawn once and holds still; a line that differs keeps
 * each excerpt's version in the same cell, and a change crossfades just those values (top line first, a few
 * milliseconds apart, so the edit reads as a sweep down the file). The cell keeps the height of its longest
 * version, so the pane never jumps when a value wraps. Only the showing version is exposed to assistive tech.
 */
export const ExcerptLines = ({
  excerpts,
  active,
  ariaLabel,
  lit = [],
  className,
}: {
  excerpts: readonly { code: string; marks: readonly ExcerptMark[] }[];
  active: number;
  ariaLabel: string;
  lit?: readonly ExcerptMark[];
  className?: string;
}) => {
  const versions = excerpts.map(({ code }) => code.split('\n'));
  const length = Math.max(...versions.map((lines) => lines.length));
  const marks = excerpts[active]?.marks ?? [];

  return (
    <pre
      aria-label={ariaLabel}
      className={cn(
        'font-mono text-[0.75rem] leading-[1.7] text-player-fg selection:bg-brand-500/45 sm:text-[0.8125rem]',
        className
      )}
    >
      <code className="grid">
        {Array.from({ length }, (_, index) => {
          const lines = versions.map((version) => version[index] ?? '');
          const shared = lines.every((line) => line === lines[0]);
          const mark = marks[index] ?? null;

          return (
            <span
              // The lines of a fixed excerpt never reorder.
              key={index}
              data-lit={mark && lit.includes(mark) ? '' : undefined}
              className={cn('flex px-4 transition-colors duration-300 sm:px-5', mark && MARK_CLASS[mark])}
            >
              <span
                aria-hidden="true"
                data-gutter=""
                className="w-6 shrink-0 pr-4 text-right tabular-nums text-player-fg/30 transition-colors duration-300 select-none sm:w-7"
              >
                {index < (versions[active]?.length ?? length) ? index + 1 : null}
              </span>
              {shared ? (
                <LineBody line={lines[0]} tokenize={tokenizeJsonLine} />
              ) : (
                <span className="grid min-w-0 flex-1">
                  {lines.map((line, version) => (
                    <span
                      key={version}
                      aria-hidden={version === active ? undefined : true}
                      data-showing={version === active ? '' : undefined}
                      style={{ transitionDelay: `${index * 8}ms` }}
                      className="flex min-w-0 [grid-area:1/1] opacity-0 blur-[3px] select-none data-showing:select-text transition-[opacity,filter] duration-200 ease-[var(--ease-out-expo)] data-showing:opacity-100 data-showing:blur-none data-showing:duration-300 motion-reduce:blur-none"
                    >
                      <LineBody line={line} tokenize={tokenizeJsonLine} />
                    </span>
                  ))}
                </span>
              )}
            </span>
          );
        })}
      </code>
    </pre>
  );
};

/** A screen's title bar: an icon and a file name on the left, a detail on the right. */
export const PanelBar = ({
  icon,
  label,
  detail,
  className,
}: {
  icon?: ReactNode;
  label: ReactNode;
  detail?: ReactNode;
  className?: string;
}) => (
  <div
    className={cn(
      'flex h-10 items-center gap-2 border-b border-player-fg/10 px-4 font-mono text-xs text-player-fg/75 sm:px-5 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-brand-300',
      className
    )}
  >
    {icon}
    <span className="min-w-0 truncate">{label}</span>
    {detail && <span className="ml-auto shrink-0 tabular-nums text-player-fg/50">{detail}</span>}
  </div>
);

/** A standalone code excerpt: a labelled screen on the player ink, the same object as the template editor. */
export const CodeBlock = ({
  label,
  ariaLabel,
  code,
  language,
  icon,
  className,
}: {
  label: string;
  ariaLabel: string;
  code: string;
  language: 'json' | 'shell';
  icon?: ReactNode;
  className?: string;
}) => (
  <figure
    className={cn(
      'min-w-0 overflow-hidden rounded-2xl bg-player-ink shadow-lg shadow-brand-900/10 ring-1 ring-foreground/10',
      className
    )}
  >
    <figcaption>
      <PanelBar icon={icon} label={label} />
    </figcaption>
    <CodeLines code={code} language={language} ariaLabel={ariaLabel} className="py-4" />
  </figure>
);
