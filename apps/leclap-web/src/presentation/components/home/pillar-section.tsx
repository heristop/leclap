import type { ReactNode } from 'react';
import { SectionHeading } from './section-heading';

/**
 * One of the landing's pillar sections: the H2 that names the claim (eyebrow, title, one supporting line),
 * an optional intro of its own, then the existing deep-dive sections nested beneath it with their headings
 * demoted to H3. The pillars lead the page in this order: template engine, deterministic, agents, runtimes.
 */
export const PillarSection = ({
  id,
  eyebrow,
  title,
  subtitle,
  intro,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  intro?: ReactNode;
  children?: ReactNode;
}) => (
  <section id={id} className="scroll-mt-20 bg-background text-foreground">
    <div className="pt-24 sm:pt-32">
      <SectionHeading eyebrow={eyebrow} title={title} subtitle={subtitle} />
      {intro && <div className="mx-auto mt-12 w-full max-w-6xl px-4 sm:mt-16 sm:px-6">{intro}</div>}
    </div>
    {children ?? <div aria-hidden="true" className="h-24 sm:h-32" />}
  </section>
);
