// The part of @clack/prompts the commands use, loaded on the first question only: a run that asks nothing
// (a flag for each, --yes, CI, an agent, no terminal) never pays for the library.

/** The answer of a prompt the user cancelled (Ctrl+C or Escape). */
export const CANCELLED = Symbol('cancelled');

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

export interface Clack {
  select(options: { message: string; options: SelectOption[]; initialValue?: string }): Promise<unknown>;
  text(options: {
    message: string;
    placeholder?: string;
    defaultValue?: string;
    validate: (value: string | undefined) => string | undefined;
  }): Promise<unknown>;
  confirm(options: { message: string; initialValue?: boolean }): Promise<unknown>;
  isCancel(value: unknown): boolean;
}

export interface Spinner {
  start(message: string): void;
  stop(message: string): void;
  error(message: string): void;
}

export interface ClackWithSpinner extends Clack {
  spinner(): Spinner;
}

/** What a prompter needs from the library: injectable, so the questions run against a scripted terminal. */
export type LoadClack = () => Promise<Clack>;

export function loadClack(): Promise<ClackWithSpinner> {
  return import('@clack/prompts');
}
