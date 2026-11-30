import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Check, Copy as CopyIcon } from '@/presentation/components/icons';
import { SegmentedControl } from '@/presentation/components/ui';
import { ShellCommand } from '@/presentation/components/home/code-block';
import {
  PACKAGE_MANAGERS,
  isPackageManager,
  quickStartScript,
  quickStartSteps,
  type PackageManager,
} from './quick-start.logic';
import { useCopyFlash } from './use-copy-flash';
import './quick-start.css';

// The CLI quick start as one terminal: a single screen on the player ink (the landing's code screens, in both
// themes), the package-manager switch in its title bar, the three steps as the lines you type, in order. Each line
// copies itself; Copy all hands over the whole script. It used to be three separate dark cards, each with its own
// shadow and copy icon: three objects for one task, and the eye had to stitch them back into a sequence.

const COPY_TARGET =
  'relative grid shrink-0 place-items-center rounded-lg transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300 before:absolute before:-inset-1 before:content-[""]';

/** A copy button with its own confirmation: the icon turns into a check, and the status line says so. */
const CopyButton = ({ text, label, className }: { text: string; label: string; className?: string }) => {
  const { copied, copy } = useCopyFlash();
  const { t } = useTranslation('common', { keyPrefix: 'quickStart' });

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
          copied ? 'text-success' : 'text-player-fg/45 hover:bg-player-fg/10 hover:text-player-fg',
          className
        )}
      >
        {copied ? <Check aria-hidden="true" className="size-4 pop-in" /> : <CopyIcon aria-hidden="true" size={16} />}
      </button>
      <span role="status" className="sr-only">
        {copied ? t('copied') : ''}
      </span>
    </>
  );
};

/** Copy all, in words: the one action in the title bar that is not the switch. */
const CopyAll = ({ script }: { script: string }) => {
  const { copied, copy } = useCopyFlash();
  const { t } = useTranslation('common', { keyPrefix: 'quickStart' });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          copy(script);
        }}
        className={cn(
          COPY_TARGET,
          'grid-flow-col gap-1.5 px-2.5 py-1.5 font-mono text-xs',
          copied ? 'text-success' : 'text-player-fg/60 hover:bg-player-fg/10 hover:text-player-fg'
        )}
      >
        {copied ? <Check aria-hidden="true" className="size-3.5 pop-in" /> : <CopyIcon aria-hidden="true" size={14} />}
        {copied ? t('copied') : t('copyAll')}
      </button>
      <span role="status" className="sr-only">
        {copied ? t('copied') : ''}
      </span>
    </>
  );
};

export const QuickStart = ({ className }: { className?: string }) => {
  const { t } = useTranslation('common', { keyPrefix: 'quickStart' });
  const [pm, setPm] = useState<PackageManager>('npm');
  // The first paint keeps its lines still: only a switch re-types them.
  const [switched, setSwitched] = useState(false);
  const steps = quickStartSteps(pm);

  return (
    <figure
      aria-label={t('label')}
      className={cn(
        'overflow-hidden rounded-2xl bg-player-ink text-left text-player-fg shadow-2xl shadow-brand-950/20 ring-1 ring-foreground/10 selection:bg-brand-500/45 dark:ring-player-fg/10',
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-player-fg/10 py-2 pr-2 pl-2.5 sm:pr-3 sm:pl-3">
        <SegmentedControl
          value={pm}
          ariaLabel={t('packageManager')}
          onChange={(value) => {
            if (!isPackageManager(value)) return;

            setSwitched(true);
            setPm(value);
          }}
          options={PACKAGE_MANAGERS.map((name) => ({ value: name, label: name }))}
          classNames={{
            track: 'bg-player-fg/[0.06]',
            thumb: 'bg-player-fg/12 shadow-none ring-1 ring-player-fg/15',
            button: 'min-h-9 px-3 font-mono text-xs',
            active: 'text-player-fg',
            inactive: 'text-player-fg/50 hover:text-player-fg/85',
          }}
        />
        <CopyAll script={quickStartScript(pm)} />
      </div>
      <div role="list" className="py-3 sm:py-4">
        {steps.map(({ id, command }, index) => (
          <div
            key={id}
            role="listitem"
            // The doc pages' Copy-page export reads the command from here (see docMarkdown.ts).
            data-md-command={command}
            data-md-label={t(`steps.${id}`)}
            className="group flex items-center gap-3 py-1 pr-2 pl-4 transition-colors duration-200 hover:bg-player-fg/[0.035] sm:pr-3 sm:pl-5"
          >
            <span
              aria-hidden="true"
              className="w-4 shrink-0 self-start pt-[1.375rem] font-mono text-[0.6875rem] tabular-nums text-player-fg/30 select-none"
            >
              {index + 1}
            </span>
            <div className="min-w-0 flex-1 py-1">
              <p className="font-mono text-[0.6875rem] leading-5 text-player-fg/55"># {t(`steps.${id}`)}</p>
              <code
                key={`${pm}-${id}`}
                className={cn('flex font-mono text-[0.8125rem] leading-6 sm:text-sm', switched && 'quick-start-swap')}
              >
                <span aria-hidden="true" className="shrink-0 pr-2.5 text-player-fg/35 select-none">
                  $
                </span>
                <ShellCommand command={command} />
              </code>
            </div>
            <CopyButton text={command} label={t('copy', { command })} />
          </div>
        ))}
      </div>
    </figure>
  );
};
