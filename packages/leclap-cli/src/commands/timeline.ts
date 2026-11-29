import { defineCommand } from 'citty';
import { expandSectionsSafe, resolveFormat, videoTimeline } from 'ffmpeg-video-composer';
import { contentFromArg } from '../content-file.js';
import { CONFIG_ARG } from '../project-file.js';
import { loadProjectTemplate } from '../project-template.js';
import { CONTENT_ARG } from '../render-args.js';
import { formatTimeline } from '../snapshot-args.js';
import { TEMPLATE_ARG_DESCRIPTION } from '../template-ref.js';
import { emitFailure, formatName } from './snapshot.js';

// `leclap timeline <template> [--json]`: where everything sits on the whole video — each section's
// absolute start/end, every motion event, beats and cues — without rendering. The template, the content and
// the project file are read as `leclap render` reads them, so a repeated or scoped template times as it renders.

export const timeline = defineCommand({
  meta: { name: 'timeline', description: 'Print a template timeline: sections, motion events, beats and cues' },
  args: {
    template: { type: 'positional', description: TEMPLATE_ARG_DESCRIPTION, required: true },
    json: { type: 'boolean', description: 'Emit the timeline as JSON', default: false },
    format: { type: 'string', description: 'Time one format of the template: landscape | portrait | square' },
    ...CONTENT_ARG,
    ...CONFIG_ARG,
  },
  async run({ args }) {
    try {
      // No --content is no field values, never a lenient stand-in: a repeat over a list only the content
      // supplies is refused instead of timed with one invented item.
      const fields = await contentFromArg(args.content, process.cwd());
      const { template, flags } = await loadProjectTemplate(
        args.template,
        {},
        { cwd: process.cwd(), config: args.config, ffmpeg: false }
      );
      const expansion = expandSectionsSafe(template, fields, { project: flags.project });

      if (!expansion.ok) throw new Error(expansion.error.message);

      const format = args.format === undefined ? undefined : formatName(args.format);
      const resolved = resolveFormat(expansion.data, format);

      if (resolved.issues.length > 0) throw new Error(resolved.issues.map((issue) => issue.message).join('; '));

      const result = videoTimeline(resolved.descriptor);

      process.stdout.write(args.json ? `${JSON.stringify(result)}\n` : `${formatTimeline(result).join('\n')}\n`);
    } catch (error) {
      emitFailure(error, args.json);
    }
  },
});
