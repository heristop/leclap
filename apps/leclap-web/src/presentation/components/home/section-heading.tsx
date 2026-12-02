import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Settle } from './settle';

/**
 * The landing's section header: one headline and, when it earns one, one supporting line, centred, settling into
 * place whole as it scrolls into view (settle.css, no overshoot on text). Every section after the hero opens with it,
 * so the page keeps one type ramp from the film down to the features. The homepage's headings carry no eyebrow: the
 * headline speaks for itself, and a label restating it ("FAQ" over "Questions, answered") was the noise that made
 * the page read as ten announcements. Other pages may still pass one; it is the one lavender line, brand-700 on the
 * light page, brand-300 on the dark one, its trailing tracking pulled back so the centred label sits on the axis.
 * The supporting line is balanced rather than left with a widow, and held to a measure of about 70 characters
 * (34rem of Oswald): at the full 42rem it ran to 95 on a desktop, a line the eye loses its place on. The headline's tight 0.95 leading is the English cut: Oswald's accented
 * capitals rise to 1.075em against a 0.81em cap height, so in the other languages (É, À, Ä, Ñ…) a wrapped
 * line's accents would strike the letters above; there it opens to 1.16.
 * An `h3` is a sub-section inside one of the pillars, so it steps down a size (display-xl): only the pillar
 * headings carry the full section size, which is what lets the page read as chapters rather than equal blocks.
 * `aside` is a quiet line under the supporting one (a credential), kept inside the header so it fades in
 * with it and sits on the same centre axis.
 */
export const SectionHeading = ({
  eyebrow,
  lead,
  title,
  subtitle,
  as: Heading = 'h2',
  aside,
  className,
}: {
  eyebrow?: string;
  /** One plain sentence above the headline that states what the section proves, read before anything moves. */
  lead?: string;
  title: string;
  subtitle?: string;
  /** `h3` for the sections nested under one of the landing's pillar headings. */
  as?: 'h2' | 'h3';
  aside?: ReactNode;
  className?: string;
}) => {
  const nested = Heading === 'h3';

  return (
    <Settle className={cn('mx-auto max-w-4xl px-4 text-center sm:px-6', className)}>
      {eyebrow && (
        <p
          className={cn(
            '-mr-[0.3em] mb-4 text-xs font-semibold uppercase tracking-[0.3em]',
            nested ? 'text-muted-foreground' : 'text-brand-700 dark:text-brand-300'
          )}
        >
          {eyebrow}
        </p>
      )}
      {lead && (
        <p className="mx-auto mb-5 max-w-2xl text-lg leading-snug font-medium text-foreground/85 text-balance sm:text-xl">
          {lead}
        </p>
      )}
      <Heading
        className={cn(
          'font-display font-bold uppercase leading-[0.95] tracking-[-0.015em] text-balance [&:not(:lang(en))]:leading-[1.16]',
          nested ? 'text-[length:var(--text-display-xl)]' : 'text-[length:var(--text-display-section)]'
        )}
      >
        {title}
      </Heading>
      {subtitle && (
        <p className="mx-auto mt-5 max-w-[34rem] text-lg leading-relaxed text-gray-400 text-balance">{subtitle}</p>
      )}
      {aside && <div className="mt-7">{aside}</div>}
    </Settle>
  );
};
