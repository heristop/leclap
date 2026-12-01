import type { ReactNode } from 'react';
import { SectionHeading } from './section-heading';

/**
 * One of the landing's pillar sections: the H2 that names the claim (title, one supporting line),
 * an optional intro of its own, then the existing deep-dive sections nested beneath it with their headings
 * demoted to H3. The pillars lead the page in this order: template engine, deterministic, agents, runtimes.
 * The rhythm has two steps: a pillar opens 240px under whatever came before it (on desktop), while the
 * sections nested in it sit 160px apart, so a chapter break always reads wider than a break inside one.
 * The nested sections keep their own padding when they stand alone; here it is set for them.
 */
export const PillarSection = ({
  id,
  eyebrow,
  lead,
  title,
  subtitle,
  aside,
  intro,
  children,
}: {
  id: string;
  eyebrow?: string;
  lead?: string;
  title: string;
  subtitle: string;
  aside?: ReactNode;
  intro?: ReactNode;
  children?: ReactNode;
}) => (
  <section id={id} className="scroll-mt-20 bg-background text-foreground">
    <div className="pt-28 sm:pt-40">
      <SectionHeading eyebrow={eyebrow} lead={lead} title={title} subtitle={subtitle} aside={aside} />
      {intro && <div className="mx-auto mt-12 w-full max-w-6xl px-4 sm:mt-16 sm:px-6">{intro}</div>}
    </div>
    {children ? (
      <div className="[&>section]:py-16 sm:[&>section]:py-20">{children}</div>
    ) : (
      <div aria-hidden="true" className="h-16 sm:h-20" />
    )}
  </section>
);
