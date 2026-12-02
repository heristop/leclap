import type { ReactNode } from 'react';
import { SectionHeading } from './section-heading';

/**
 * One of the landing's pillar sections: the H2 that names the claim (title, one supporting line),
 * an optional intro of its own, then the existing deep-dive sections nested beneath it with their headings
 * demoted to H3. The pillars lead the page in this order: template engine, deterministic, agents, runtimes.
 * The rhythm has two steps, named in index.css: a pillar opens `chapter` (10rem) under whatever came before it
 * and closes flush, so the next one's opening is the whole break: with a closing band of its own the gap ran to
 * 15rem, a third of a laptop screen left empty between two chapters. The sections nested in a pillar are padded
 * by `scene`, so they sit two `scene`s apart. A heading stands `heading-gap` above
 * what it introduces. The nested sections keep their own padding when they stand alone; here it is set for them.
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
    <div className="pt-chapter">
      <SectionHeading eyebrow={eyebrow} lead={lead} title={title} subtitle={subtitle} aside={aside} />
      {intro && <div className="mx-auto mt-heading-gap w-full max-w-6xl px-4 sm:px-6">{intro}</div>}
    </div>
    {children && <div className="[&>section]:py-scene">{children}</div>}
  </section>
);
