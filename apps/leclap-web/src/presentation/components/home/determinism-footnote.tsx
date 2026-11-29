import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Check, Code2, Hash } from '@/presentation/components/icons';
import { PanelBar, ShellLine } from './code-block';
import './determinism-footnote.css';

const COMMANDS = [
  { line: 'leclap render --set … --manifest', caption: 'record', icon: <Hash aria-hidden="true" /> },
  { line: 'leclap verify --rerender', caption: 'check', icon: <Check aria-hidden="true" /> },
] as const;

/** One command and what it does: the command in its column, a leader across the gap, the caption in its own. */
const Row = ({ line, caption, icon, row }: { line: string; caption: string; icon: ReactNode; row: number }) => (
  <div className="grid gap-1.5 sm:col-span-3 sm:grid-cols-subgrid sm:items-center">
    <dt className="flex items-baseline gap-2.5 text-[0.8125rem] sm:text-sm">
      <span aria-hidden="true" className="select-none text-player-fg/40">
        $
      </span>
      <ShellLine
        line={line}
        className="dfn-type inline-block"
        style={{ '--chars': line.length, '--row': row } as CSSProperties}
      />
    </dt>
    <dd
      className="m-0 flex items-center gap-1.5 pl-5 sm:col-span-2 sm:grid sm:grid-cols-subgrid sm:gap-x-4 sm:pl-0"
      style={{ '--row': row } as CSSProperties}
    >
      <span aria-hidden="true" className="dfn-lead hidden h-px border-t border-dashed border-player-fg/25 sm:block" />
      <span className="dfn-say flex items-center gap-1.5 text-sm text-player-fg/75 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-brand-300">
        {icon}
        {caption}
      </span>
    </dd>
  </div>
);

/**
 * The engineers' footnote under the determinism section: the two CLI commands as a small terminal, each command
 * in one column and what it does in the next, joined by a leader, with the per-platform caveat and the link to
 * how it works set apart in the card's foot. The commands type themselves out as the card rises, one after the
 * other (determinism-footnote.css); at rest they stand typed. Never translated: the commands are what you type.
 */
export const DeterminismFootnote = () => {
  const { t } = useTranslation('home');

  return (
    <figure className="dfn mx-auto w-full max-w-2xl overflow-hidden rounded-2xl bg-player-ink text-player-fg shadow-lg shadow-brand-900/10 ring-1 ring-foreground/10">
      <figcaption>
        <PanelBar icon={<Code2 aria-hidden="true" />} label={t('determinism.commandsLabel')} />
      </figcaption>
      <dl className="m-0 grid gap-y-4 px-4 py-5 sm:grid-cols-[max-content_minmax(1.5rem,1fr)_max-content] sm:gap-x-4 sm:gap-y-3 sm:px-5">
        {COMMANDS.map(({ line, caption, icon }, row) => (
          <Row key={line} line={line} caption={t(`determinism.footnote.${caption}`)} icon={icon} row={row} />
        ))}
      </dl>
      <p className="dfn-rise m-0 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-player-fg/10 px-4 py-2 text-xs leading-relaxed text-player-fg/70 sm:px-5">
        <span>{t('determinism.footnote.platform')}</span>
        <a
          href="/doc/engine"
          className="group -mx-1 inline-flex min-h-11 items-center gap-1 rounded px-1 font-medium text-brand-300 underline decoration-brand-300/30 underline-offset-4 transition-colors hover:text-player-fg hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300 [&_svg]:size-3.5"
        >
          {t('determinism.footnote.link')}
          <ArrowRight aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
        </a>
      </p>
    </figure>
  );
};
