// Whisper before a render: its captions and hesitation cuts that are not pinned yet need it.

import { whisperNeeds, type TemplateWhisperNeed } from 'ffmpeg-video-composer';
import type { RenderOptions } from './render-options.js';
import { inOrder, settleWhisper, withoutWhisper, type WhisperSetupDeps } from './whisper-setup.js';

// A template that cannot be read has no need of its own: the render reads it next and reports the error.
async function needsOf(opts: RenderOptions): Promise<TemplateWhisperNeed[]> {
  const template = await opts.loadTemplate().catch(() => null);

  return template ? whisperNeeds(template) : [];
}

/**
 * Asks for what is missing at a terminal. Hesitation cuts are optional: the render goes on and says they stay in.
 * Captions have no other source: the render then stops on the engine's own error.
 */
export async function settleRenderWhisper(opts: RenderOptions, deps: Partial<WhisperSetupDeps> = {}): Promise<void> {
  await inOrder(await needsOf(opts), async (need) => {
    const gap = await settleWhisper(
      { need, machine: opts.json || opts.quiet, ...(need.optional && { without: 'keep the hesitations' }) },
      deps
    );

    if (gap && need.optional) console.error(withoutWhisper(gap, 'hesitations kept').join('\n'));
  });
}
