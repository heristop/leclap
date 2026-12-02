import { useTranslation } from 'react-i18next';
import { RENDER_OUTCOME, quickStartSteps } from './quick-start.logic';
import { Terminal, type TerminalLabels, type TerminalRow } from './terminal';

// The CLI quick start: scaffold, install, render, as the terminal's numbered lines. Install and run differ by more
// than the runner, so each row computes its own command from the shared package manager; the step names are the
// only translated words.

const STEP_IDS = quickStartSteps('npm').map(({ id }) => id);

export const QuickStart = ({
  className,
  outcome = false,
}: {
  className?: string;
  /** End the terminal on what the last command prints: the landing's promise of a first render, kept in view. */
  outcome?: boolean;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'quickStart' });

  const labels: TerminalLabels = {
    label: t('label'),
    packageManager: t('packageManager'),
    copyAll: t('copyAll'),
    copied: t('copied'),
    copy: (command) => t('copy', { command }),
  };
  const rows: TerminalRow[] = STEP_IDS.map((id) => ({
    label: t(`steps.${id}`),
    command: (pm) => quickStartSteps(pm).find((step) => step.id === id)?.command ?? '',
  }));

  return (
    <Terminal
      rows={rows}
      labels={labels}
      numbered
      outcome={outcome ? RENDER_OUTCOME : undefined}
      className={className}
    />
  );
};
