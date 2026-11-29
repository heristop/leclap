// The arguments of one FFmpeg command line with their place in it, for the BT.709 pass (core/bt709-colours.ts).

export interface Arg {
  value: string;
  start: number;
  end: number;
}

// The quote open after `char`: a quote opens a span that only the same quote character closes.
function quoteAfter(quote: string | null, char: string): string | null {
  if (quote === null) return char === '"' || char === "'" ? char : null;

  return char === quote ? null : quote;
}

// The command's arguments with their place in it, split the way parse-command.ts splits them (quotes are
// not part of a value).
export function commandArgs(command: string): Arg[] {
  const args: Arg[] = [];
  let quote: string | null = null;
  let current: Arg | null = null;

  for (const [at, char] of command.split('').entries()) {
    if (quote === null && char === ' ') {
      current = null;
      continue;
    }

    if (!current) {
      current = { value: '', start: at, end: at };
      args.push(current);
    }

    const next = quoteAfter(quote, char);

    current.value += next === quote ? char : '';
    current.end = at + 1;
    quote = next;
  }

  return args;
}
