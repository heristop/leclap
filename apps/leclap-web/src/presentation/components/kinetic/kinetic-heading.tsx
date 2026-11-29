import { Fragment, type ElementType } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';
import { kineticMotion } from './motion';
import { alignJustify, type HeadingAlign } from './kinetic-heading.logic';
import { headingGroups, revealDelay } from './split-text.logic';

type DisplayLevel = 'mega' | 'hero' | 'xl' | 'l' | 'm' | 's';

// Each level maps to the Kinetic Editorial display scale added in index.css (@theme).
const LEVEL_SIZE: Record<DisplayLevel, string> = {
  mega: 'var(--text-display-mega)',
  hero: 'var(--text-display-hero)',
  xl: 'var(--text-display-xl)',
  l: 'var(--text-display-l)',
  m: 'var(--text-display-m)',
  s: 'var(--text-display-s)',
};

function headingReveal(reduced: boolean, revealOnView: boolean) {
  return reduced || !revealOnView ? { animate: { opacity: 1, y: 0 } } : { whileInView: { opacity: 1, y: 0 } };
}

function headingTransition(reduced: boolean, index: number, stagger: number, delay: number) {
  return {
    duration: reduced ? 0 : kineticMotion.duration.base,
    delay: reduced ? 0 : revealDelay(index, stagger, delay),
    ease: [0.16, 1, 0.3, 1] as const,
  };
}

// `plainText` keeps the words as the heading's real text: no aria-label over hidden spans, and a space
// between words so plain-text extraction reads them apart.
const labelProps = (plainText: boolean | undefined, text: string) => (plainText ? {} : { 'aria-label': text });
const wordProps = (plainText: boolean | undefined) => (plainText ? {} : ({ 'aria-hidden': true } as const));
const wordGap = (plainText: boolean | undefined, index: number) => (plainText && index > 0 ? ' ' : null);

export interface KineticHeadingProps {
  text: string;
  level?: DisplayLevel;
  as?: ElementType;
  uppercase?: boolean;
  /** `responsive` centres on mobile and left-aligns at `lg+` (the `text-center lg:text-left` case). */
  align?: HeadingAlign;
  stagger?: number;
  /** Hold the whole reveal for this long (s) before the first word rises — lets a multi-line
      hero start line two where line one's stagger ends. */
  delay?: number;
  /** Play the word-by-word reveal when the heading scrolls into view (once) instead of on mount.
      Use for below-the-fold section titles so the staggered entrance is actually seen. */
  revealOnView?: boolean;
  /** Keep the words as the heading's own readable text, spaced, instead of an aria-label over hidden
      spans: the page's one H1 then reads once to a screen reader, a crawler or reader mode. */
  plainText?: boolean;
  /** Wrap between sentences, never inside one: each sentence is held together on its line (and only breaks
      when it alone is wider than the measure), so "Same template. / Same video." never splits as "Same / video.". */
  phrases?: boolean;
  className?: string;
}

// One word of the heading, rising on its place in the stagger (or settled under reduced motion).
const KineticWord = ({
  word,
  index,
  plainText,
  reduced,
  revealOnView,
  stagger,
  delay,
}: {
  word: string;
  index: number;
  plainText: boolean | undefined;
  reduced: boolean;
  revealOnView: boolean;
  stagger: number;
  delay: number;
}) => (
  <motion.span
    {...wordProps(plainText)}
    className="inline-block"
    initial={reduced ? false : { opacity: 0, y: '0.5em' }}
    {...headingReveal(reduced, revealOnView)}
    viewport={revealOnView ? { once: true, amount: 0.5 } : undefined}
    transition={headingTransition(reduced, index, stagger, delay)}
  >
    {word}
  </motion.span>
);

// The oversized Oswald hero type, revealed word-by-word on mount — each word rises in staggered, the
// signature "kinetic" entrance. Near-black ink on light (foreground); brand/gradient is reserved for
// fills/edges/meters, not big type. Honours reduced-motion (renders settled). The `as` prop keeps the
// heading semantic (h1/h2/…) while the words animate as inline-block spans.
export function KineticHeading({
  text,
  level = 'l',
  as: Tag = 'h2',
  uppercase = false,
  align = 'left',
  stagger = kineticMotion.stagger,
  delay = 0,
  revealOnView = false,
  plainText,
  phrases,
  className,
}: KineticHeadingProps) {
  const groups = headingGroups(text, phrases);
  const prefersReducedMotion = useReducedMotion();
  // Static guide HTML must remain readable before JavaScript starts.
  const reduced = typeof window === 'undefined' || Boolean(prefersReducedMotion);

  return (
    <Tag
      {...labelProps(plainText, text)}
      className={cn(
        'flex flex-wrap font-display font-bold tracking-tight text-foreground',
        alignJustify(align),
        uppercase && 'uppercase',
        className
      )}
      style={{ fontSize: LEVEL_SIZE[level], lineHeight: 0.98, columnGap: '0.24em' }}
    >
      {groups.map((group, groupIndex) => {
        // The stagger counts words across the whole heading, not within a group.
        const first = groups.slice(0, groupIndex).reduce((count, previous) => count + previous.length, 0);

        return (
          <Fragment key={`${group.join(' ')}-${groupIndex}`}>
            {/* Between flex items a bare space is not rendered; it only lets plain-text extraction read words apart. */}
            {wordGap(plainText, first)}
            <span
              className={cn('flex max-w-full flex-wrap [row-gap:inherit]', alignJustify(align))}
              style={{ columnGap: '0.24em' }}
            >
              {group.map((word, offset) => (
                <Fragment key={`${word}-${offset}`}>
                  {wordGap(plainText, offset)}
                  <KineticWord
                    word={word}
                    index={first + offset}
                    plainText={plainText}
                    reduced={reduced}
                    revealOnView={revealOnView}
                    stagger={stagger}
                    delay={delay}
                  />
                </Fragment>
              ))}
            </span>
          </Fragment>
        );
      })}
    </Tag>
  );
}

export default KineticHeading;
