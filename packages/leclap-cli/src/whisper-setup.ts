// Whisper, checked before any slow work by every command that needs it. At a terminal the user is asked: install it,
// go on without it when the command can, or stop. Anywhere else (CI, a pipe, --json, an agent) nothing is asked and
// nothing is installed. The program and the model are two questions: agreeing to one is not agreeing to the other.

import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { findWhisperGap, type WhisperGap, type WhisperNeed } from 'ffmpeg-video-composer';
import { loadClack, type LoadClack } from './prompts/clack.js';
import { isInteractive } from './prompts/interactive.js';
import { hint, step } from './ui.js';

const run = promisify(execFile);
const INSTALL = ['install', 'whisper.cpp'] as const;

/** The processes and the terminal, injectable: a test never installs anything. */
export interface WhisperSetupDeps {
  find: (need: WhisperNeed) => Promise<WhisperGap | null>;
  /** Whether a program answers to `args`. */
  answers: (binary: string, args: string[]) => Promise<boolean>;
  /** Runs a program with its output on the terminal; true when it succeeds. */
  show: (binary: string, args: string[]) => Promise<boolean>;
  load: LoadClack;
  interactive: boolean;
  print: (line: string) => void;
}

function show(binary: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(binary, args, { stdio: 'inherit' });

    child.on('error', () => {
      resolve(false);
    });
    child.on('close', (code) => {
      resolve(code === 0);
    });
  });
}

async function answers(binary: string, args: string[]): Promise<boolean> {
  return run(binary, args, { timeout: 15_000 }).then(
    () => true,
    () => false
  );
}

function terminal(): boolean {
  const { stdin, stdout, env } = process;

  return isInteractive({ stdinTTY: stdin.isTTY, stdoutTTY: stdout.isTTY, env, yes: false });
}

const DEPS: WhisperSetupDeps = {
  find: (need) => findWhisperGap(need),
  answers,
  show,
  load: loadClack,
  interactive: false,
  print: (line) => {
    console.error(line);
  },
};

export interface WhisperAsk {
  need: WhisperNeed;
  /** What the command does without Whisper, as a choice ("cut the silences only"); left out when it can do nothing. */
  without?: string;
  /** The output is read by a program (--json, --srt): never ask. */
  machine?: boolean;
}

type Answer = 'install' | 'without' | 'stop';

async function ask(deps: WhisperSetupDeps, message: string, install: string, without?: string): Promise<Answer> {
  const clack = await deps.load();
  const value = await clack.select({
    message,
    options: [
      { value: 'install', label: install },
      ...(without ? [{ value: 'without', label: `Continue without it: ${without}` }] : []),
      { value: 'stop', label: 'Stop' },
    ],
    // Enter alone never installs.
    initialValue: without ? 'without' : 'stop',
  });

  return clack.isCancel(value) ? 'stop' : (value as Answer);
}

function stopped(): Error {
  return new Error('stopped: nothing was written');
}

// Homebrew only, and only when it is there: the one package whisper.cpp keeps current on macOS and Linux.
async function offerProgram(deps: WhisperSetupDeps, gap: WhisperGap, asked: WhisperAsk): Promise<WhisperGap | null> {
  if (!(await deps.answers('brew', ['--version']))) return gap;

  const command = ['brew', ...INSTALL].join(' ');
  const size = gap.megabytes > 0 ? ` The ${gap.model} model (${gap.megabytes} MB) is asked about next.` : '';
  const answer = await ask(deps, `${gap.what}. Install it now?${size}`, `Install it: ${command}`, asked.without);

  if (answer === 'stop') throw stopped();

  if (answer === 'without') return gap;

  const installed = await deps.show('brew', [...INSTALL]);
  const left = installed ? await deps.find(asked.need) : gap;

  if (left?.part === 'program' || !(await deps.answers('whisper-cli', ['--help']))) {
    deps.print(step(`${command} did not leave a whisper-cli that runs`));

    return gap;
  }

  return left;
}

async function offerModel(deps: WhisperSetupDeps, gap: WhisperGap, asked: WhisperAsk): Promise<WhisperGap | null> {
  const answer = await ask(
    deps,
    `${gap.what}. Download it now?`,
    `Download it: ${gap.megabytes} MB, once, from huggingface.co`,
    asked.without
  );

  if (answer === 'stop') throw stopped();

  if (answer === 'without') return gap;

  process.env.LECLAP_WHISPER_DOWNLOAD = '1';
  deps.print(step(`downloading the ${gap.model} model (${gap.megabytes} MB)`));

  return null;
}

/** What Whisper still lacks once the user has been asked, null when it can run. Throws when the user stops. */
export async function settleWhisper(
  asked: WhisperAsk,
  given: Partial<WhisperSetupDeps> = {}
): Promise<WhisperGap | null> {
  const deps = { ...DEPS, interactive: terminal(), ...given };
  const gap = await deps.find(asked.need);

  if (!gap || !deps.interactive || asked.machine) return gap;

  const left = gap.part === 'program' ? await offerProgram(deps, gap, asked) : gap;

  return left?.part === 'model' ? offerModel(deps, left, asked) : left;
}

/** The two lines of a run that goes on without Whisper. */
export function withoutWhisper(gap: WhisperGap, instead: string): string[] {
  return [step(`${gap.what}: ${instead}`), hint(`    ${gap.how}`)];
}

/** Whisper, or an error that says how to get it: for what cannot be done without. */
export async function requireWhisper(asked: WhisperAsk, given: Partial<WhisperSetupDeps> = {}): Promise<void> {
  const gap = await settleWhisper(asked, given);

  if (gap) throw new Error(`${gap.code}: ${gap.what}. ${gap.how}`);
}

/** Settles the needs one after the other: each may ask a question. */
export async function inOrder<Need>(needs: readonly Need[], settle: (need: Need) => Promise<void>): Promise<void> {
  if (needs.length === 0) return;

  const [need, ...rest] = needs;

  await settle(need);
  await inOrder(rest, settle);
}
