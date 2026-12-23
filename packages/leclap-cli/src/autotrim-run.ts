// `leclap transcribe <video> --autotrim` from the check for Whisper to the printed summary.

import { autotrimVideo, type AutotrimRun } from './autotrim.js';
import { wordmark } from './theme.js';
import { settleWhisper, withoutWhisper } from './whisper-setup.js';

/** Trims the video and prints what was cut. Without Whisper the silences go and the hesitations stay. */
export async function runAutotrim(run: AutotrimRun): Promise<void> {
  process.stdout.write(wordmark());

  const need = { model: run.model ?? 'small', words: true } as const;
  const without = run.keepPauses ? undefined : 'cut the silences, keep the hesitations';
  const gap = run.hesitations ? await settleWhisper({ need, without }) : null;

  if (gap && run.keepPauses) {
    throw new Error(
      `${gap.what}: nothing to cut. Hesitations need Whisper and --keep-pauses leaves the silences alone, ` +
        `so no video was written. ${gap.how}`
    );
  }

  const { lines } = await autotrimVideo({ ...run, ...(gap && { hesitations: false }) });

  console.log(lines.join('\n'));

  if (gap) console.error(withoutWhisper(gap, 'silences cut, hesitations kept').join('\n'));
}
