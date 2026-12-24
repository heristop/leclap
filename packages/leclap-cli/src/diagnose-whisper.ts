// The Whisper half of `leclap diagnose`: the transcriber found and the models on disk. Optional: renders without
// captions from speech or hesitation cuts never need it.

import path from 'node:path';
import pc from 'picocolors';
import { cachedModels, detectWhisperBackend, findWhisperGap } from 'ffmpeg-video-composer';
import { dot, ok, statusRow } from './theme.js';

export async function whisperReport(): Promise<{ row: string; fixes: string[] }> {
  const backend = await detectWhisperBackend();
  const own = process.env.LECLAP_WHISPER_MODEL;
  const models = own ? [path.basename(own)] : cachedModels();
  const program = backend
    ? `${ok} ${backend.kind === 'whisper-cli' ? path.basename(backend.binary) : 'FFmpeg whisper filter (phrases only)'}`
    : pc.dim('✗ not found');
  const files = models.length > 0 ? models.map((name) => `${ok} ${name}`) : [pc.dim('✗ no model')];
  const gap = await findWhisperGap({ model: 'small', words: true });

  return {
    row: statusRow('whisper', [program, ...files].join(`  ${dot}  `)),
    fixes: gap ? [`Optional, for captions from speech and hesitation cuts: ${gap.how}`] : [],
  };
}
