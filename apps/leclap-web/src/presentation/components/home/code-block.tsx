import { cn } from '@/lib/utils';

/**
 * A code excerpt on the landing: a labelled, horizontally scrollable `<pre>` on the surface token. It is
 * focusable so a keyboard user can scroll a long line, and it is never translated: it is what you type.
 */
export const CodeBlock = ({
  label,
  ariaLabel,
  code,
  className,
}: {
  label: string;
  ariaLabel: string;
  code: string;
  className?: string;
}) => (
  <figure className={cn('min-w-0 overflow-hidden rounded-xl border border-divider bg-surface', className)}>
    <figcaption className="border-b border-divider px-4 py-2 font-mono text-xs text-muted-foreground">
      {label}
    </figcaption>
    <pre
      tabIndex={0}
      aria-label={ariaLabel}
      className="overflow-x-auto p-4 font-mono text-[0.8125rem] leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
    >
      <code>{code}</code>
    </pre>
  </figure>
);
