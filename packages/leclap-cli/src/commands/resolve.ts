import { defineCommand } from 'citty';
import { findingLine, resolveTemplate, type FieldInput } from 'ffmpeg-video-composer';
import { contentFromArg } from '../content-file.js';
import { CONFIG_ARG, loadProjectTemplate } from '../project-template.js';
import { CONTENT_ARG, collectRepeated, parseKeyValues } from '../render-args.js';
import { parseFormatFlag } from '../render-formats.js';
import { TEMPLATE_ARG_DESCRIPTION } from '../template-ref.js';
import { emitFailure } from './snapshot.js';
import { fail, step } from '../ui.js';

// `leclap resolve <template> [--set name=value …] [--format …]`: the descriptor the build starts from, printed
// as JSON — partials expanded, declared fields (global.fields) filled with their typed values, the format
// resolved; variables and form values stay as placeholders. Exits 1, with one line per problem on stderr,
// when the render would refuse the values.

export interface ResolveReport {
  ok: boolean;
  stdout: string;
  stderr: string[];
}

export function resolveReport(
  template: unknown,
  sets: string[],
  format?: string,
  content: Record<string, FieldInput> = {},
  project?: Record<string, unknown>
): ResolveReport {
  const values = { ...content, ...parseKeyValues(sets, 'set') };
  const result = resolveTemplate(template, values, { format, ...(project && { project }) });
  const stderr = result.errors.map((error) => findingLine(error));

  return { ok: stderr.length === 0, stdout: `${JSON.stringify(result.descriptor, null, 2)}\n`, stderr };
}

export const resolve = defineCommand({
  meta: { name: 'resolve', description: 'Print a template with its fields filled in, as a render would see it' },
  args: {
    template: { type: 'positional', description: TEMPLATE_ARG_DESCRIPTION, required: true },
    set: { type: 'string', description: 'Value for a declared field: --set name=value (repeatable)' },
    ...CONTENT_ARG,
    ...CONFIG_ARG,
    format: { type: 'string', description: 'Check one format of the template: landscape | portrait | square' },
  },
  async run({ args, rawArgs }) {
    try {
      const { template, flags } = await loadProjectTemplate(
        args.template,
        {},
        { cwd: process.cwd(), config: args.config, ffmpeg: false }
      );
      const format = args.format === undefined ? undefined : parseFormatFlag(args.format);
      const report = resolveReport(
        template,
        collectRepeated(rawArgs, 'set'),
        format,
        await contentFromArg(args.content, process.cwd()),
        flags.project
      );

      process.stdout.write(report.stdout);

      if (report.ok) return;

      console.error(fail(`${report.stderr.length} problem(s) a render would refuse`));

      for (const line of report.stderr) console.error(step(line));

      process.exitCode = 1;
    } catch (error) {
      emitFailure(error, false);
    }
  },
});
