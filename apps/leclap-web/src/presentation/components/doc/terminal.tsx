import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';
import { Check, Copy as CopyIcon } from '@/presentation/components/icons';
import { SegmentedControl } from '@/presentation/components/ui';
import { ShellCommand } from '@/presentation/components/home/code-block';
import {
  getServerSnapshot,
  getSnapshot,
  setPackageManager,
  subscribe,
  type PackageManagerState,
} from './package-manager.store';
import { PACKAGE_MANAGERS, isPackageManager } from './quick-start.logic';
import { runsPackage, terminalCommand, terminalScript, type TerminalCommand } from './terminal.logic';
import { useCopyFlash } from './use-copy-flash';
import './terminal.css';

// Every command list in the docs and on the landing is one terminal: a single screen on the player ink (the
// landing's code screens, in both themes), each line a `# comment` over a `$ command` that copies itself, and a
// Copy all in the title bar. A row that runs a package (`npx …`) puts the package-manager switch in that bar, and
// the choice is shared by every terminal on the page. It used to be a stack of separate dark cards, each with its
// own shadow and copy icon: a dozen objects for one list, and the eye had to stitch them back together.

export interface TerminalRow {
  command: TerminalCommand;
  /** What the command does, shown as the `# comment` line above it. */
  label?: string;
}

export interface TerminalLabels {
  /** The accessible name of the terminal. */
  label: string;
  packageManager: string;
  copyAll: string;
  copied: string;
  /** The accessible name of a row's copy button. */
  copy: (command: string) => string;
}

export const ENGLISH_LABELS: TerminalLabels = {
  label: 'Terminal commands',
  packageManager: 'Package manager',
  copyAll: 'Copy all',
  copied: 'Copied',
  copy: (command) => `Copy: ${command}`,
};

export const usePackageManager = (): PackageManagerState =>
  useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

const COPY_TARGET =
  'relative grid shrink-0 place-items-center rounded-lg transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300 before:absolute before:-inset-1 before:content-[""]';

/** A copy button with its own confirmation: the icon turns into a check, and the status line says so. */
const CopyButton = ({ text, label, copiedLabel }: { text: string; label: string; copiedLabel: string }) => {
  const { copied, copy } = useCopyFlash();

  return (
    <>
      <button
        type="button"
        aria-label={label}
        onClick={() => {
          copy(text);
        }}
        className={cn(
          COPY_TARGET,
          'size-9',
          copied ? 'text-success' : 'text-player-fg/45 hover:bg-player-fg/10 hover:text-player-fg'
        )}
      >
        {copied ? <Check aria-hidden="true" className="size-4 pop-in" /> : <CopyIcon aria-hidden="true" size={16} />}
      </button>
      <span role="status" className="sr-only">
        {copied ? copiedLabel : ''}
      </span>
    </>
  );
};

/** Copy all, in words: the one action in the title bar that is not the switch. */
const CopyAll = ({ script, labels }: { script: string; labels: TerminalLabels }) => {
  const { copied, copy } = useCopyFlash();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          copy(script);
        }}
        className={cn(
          COPY_TARGET,
          'min-h-11 sm:min-h-9 grid-flow-col gap-1.5 px-2.5 py-1.5 font-mono text-xs',
          copied ? 'text-success' : 'text-player-fg/60 hover:bg-player-fg/10 hover:text-player-fg'
        )}
      >
        {copied ? <Check aria-hidden="true" className="size-3.5 pop-in" /> : <CopyIcon aria-hidden="true" size={14} />}
        {copied ? labels.copied : labels.copyAll}
      </button>
      <span role="status" className="sr-only">
        {copied ? labels.copied : ''}
      </span>
    </>
  );
};

export const Terminal = ({
  rows,
  labels = ENGLISH_LABELS,
  numbered = false,
  className,
}: {
  rows: readonly TerminalRow[];
  labels?: TerminalLabels;
  /** Number the lines when they are steps to follow in order, not a list to pick from. */
  numbered?: boolean;
  className?: string;
}) => {
  const { pm, switched } = usePackageManager();
  const commands = rows.map((row) => row.command);
  const hasSwitch = runsPackage(commands);
  const hasCopyAll = rows.length > 1;

  return (
    <figure
      aria-label={labels.label}
      className={cn(
        'overflow-hidden rounded-2xl bg-player-ink text-left text-player-fg shadow-2xl shadow-brand-950/20 ring-1 ring-foreground/10 selection:bg-brand-500/45 dark:ring-player-fg/10',
        className
      )}
    >
      {hasSwitch || hasCopyAll ? (
        <div
          className={cn(
            'flex items-center gap-3 border-b border-player-fg/10 py-2 pr-2 pl-2.5 sm:pr-3 sm:pl-3',
            hasSwitch ? 'justify-between' : 'justify-end'
          )}
        >
          {hasSwitch ? (
            <SegmentedControl
              value={pm}
              ariaLabel={labels.packageManager}
              onChange={(value) => {
                if (isPackageManager(value)) setPackageManager(value);
              }}
              options={PACKAGE_MANAGERS.map((name) => ({ value: name, label: name }))}
              classNames={{
                track: 'bg-player-fg/[0.06]',
                thumb: 'bg-player-fg/12 shadow-none ring-1 ring-player-fg/15',
                button: 'min-h-11 px-3 font-mono text-xs sm:min-h-9',
                active: 'text-player-fg',
                inactive: 'text-player-fg/50 hover:text-player-fg/85',
              }}
            />
          ) : null}
          {hasCopyAll ? <CopyAll script={terminalScript(commands, pm)} labels={labels} /> : null}
        </div>
      ) : null}
      <div role="list" className="py-3 sm:py-4">
        {rows.map(({ command, label }, index) => {
          const text = terminalCommand(command, pm);

          return (
            <div
              key={`${index}-${label ?? ''}`}
              role="listitem"
              // The doc pages' Copy-page export reads the command from here (see docMarkdown.ts).
              data-md-command={text}
              data-md-label={label ?? ''}
              className="group flex items-center gap-3 py-1 pr-2 pl-4 transition-colors duration-200 hover:bg-player-fg/[0.035] sm:pr-3 sm:pl-5"
            >
              {numbered ? (
                <span
                  aria-hidden="true"
                  className="w-4 shrink-0 self-start pt-[1.375rem] font-mono text-xs tabular-nums text-player-fg/30 select-none"
                >
                  {index + 1}
                </span>
              ) : null}
              <div className="min-w-0 flex-1 py-1">
                {label ? (
                  <p className="font-mono text-xs leading-5 text-player-fg/55 [overflow-wrap:anywhere]">
                    {/* A flag in a comment (`--json`) stays whole, like in the command: break between words only. */}
                    {`#\u00a0${label}`.split(' ').map((word, position) => (
                      <span key={position} className="whitespace-nowrap">
                        {position > 0 ? ' ' : ''}
                        {word}
                      </span>
                    ))}
                  </p>
                ) : null}
                <code
                  key={`${pm}-${index}`}
                  className={cn('flex font-mono text-[0.8125rem] leading-6 sm:text-sm', switched && 'terminal-swap')}
                >
                  <span aria-hidden="true" className="shrink-0 pr-2.5 text-player-fg/35 select-none">
                    $
                  </span>
                  <ShellCommand command={text} />
                </code>
              </div>
              <CopyButton text={text} label={labels.copy(text)} copiedLabel={labels.copied} />
            </div>
          );
        })}
      </div>
    </figure>
  );
};
