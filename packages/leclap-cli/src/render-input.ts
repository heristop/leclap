// What `leclap render` renders: the arguments that name it, and the clean errors when they do not.

import { CONFIG_ARG } from './project-template.js';
import { CONTENT_ARG } from './render-args.js';
import { errorMessage } from './render-errors.js';
import { TEMPLATE_ARG_DESCRIPTION, resolveTemplateRef, type TemplateRef } from './template-ref.js';
import { fail } from './ui.js';

export const TEMPLATE_ARG = {
  template: { type: 'positional', description: TEMPLATE_ARG_DESCRIPTION, required: true },
} as const;

export const SOURCE_ARGS = { ...CONTENT_ARG, ...CONFIG_ARG } as const;

// Fail with a machine-readable `{ok:false,error}` on stdout in --json mode (so a consumer parsing
// stdout still gets the documented shape), or a coloured human error on stderr otherwise. Exits 1.
export function emitError(message: string, json: boolean): never {
  if (json) process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);

  if (!json) console.error(fail(message));

  return process.exit(1);
}

// The template the positional names; a miss is a clean error + exit.
export function templateRef(ref: string, json: boolean): Promise<TemplateRef> {
  return resolveTemplateRef(ref, process.cwd()).catch((error: unknown) => emitError(errorMessage(error), json));
}
