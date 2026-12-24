// whisper.cpp's `--output-json-full` transcript → raw words. Tokens starting with a space open a word,
// the others (sub-words, punctuation) extend it; `[_BEG_]`-style special tokens are skipped. A word's
// DTW time is its last SPOKEN token's (punctuation tokens align to the pause after it). Pure.

import { isUtf8 } from 'node:buffer';
import type { RawWord } from '@/core/captions/word-timing';

interface WhisperToken {
  text?: unknown;
  offsets?: { from?: unknown; to?: unknown };
  p?: unknown;
  t_dtw?: unknown;
}

interface WhisperJson {
  result?: { language?: unknown };
  transcription?: Array<{ tokens?: WhisperToken[] }>;
}

interface Building {
  text: string;
  from: number;
  to: number;
  dtw: number | null;
  scores: number[];
}

const SPECIAL = /^\[_.*\]$|^<\|.*\|>$/;
const PUNCTUATION = /^[\p{P}\s]+$/u;

function seconds(value: unknown): number {
  return typeof value === 'number' ? value / 1000 : 0;
}

function finish(word: Building): RawWord {
  const confidence = word.scores.reduce((sum, value) => sum + value, 0) / Math.max(1, word.scores.length);

  return {
    text: word.text.trim(),
    from: word.from,
    to: word.to,
    dtw: word.dtw,
    confidence: Number(confidence.toFixed(4)),
  };
}

function extend(word: Building, token: WhisperToken, text: string): void {
  word.text += text;
  word.to = seconds(token.offsets?.to);

  if (typeof token.p === 'number') word.scores.push(token.p);

  if (typeof token.t_dtw === 'number' && token.t_dtw >= 0 && !PUNCTUATION.test(text)) word.dtw = token.t_dtw / 100;
}

function appendToken(
  words: RawWord[],
  current: Building | null,
  token: WhisperToken,
  text: string,
  opens: (current: Building, text: string) => boolean
): Building {
  if (current !== null && !opens(current, text)) {
    extend(current, token, text);

    return current;
  }

  if (current?.text.trim()) words.push(finish(current));

  const next: Building = { text: '', from: seconds(token.offsets?.from), to: 0, dtw: null, scores: [] };
  extend(next, token, text);

  return next;
}

// Written without spaces: a phrase comes back as one word.
const UNSPACED = new Set(['ja', 'zh']);
const CLAUSE_END = /[、﹑，。！？；,.!?;]\s*$/;

function opensWord(_current: Building, text: string): boolean {
  return text.startsWith(' ');
}

function opensClause(current: Building, text: string): boolean {
  return CLAUSE_END.test(current.text) && !PUNCTUATION.test(text);
}

function tokenWords(tokens: readonly WhisperToken[], opens: typeof opensWord): RawWord[] {
  const words: RawWord[] = [];
  let current: Building | null = null;

  for (const token of tokens) {
    const text = typeof token.text === 'string' ? token.text : '';

    if (!text || SPECIAL.test(text.trim())) continue;

    current = appendToken(words, current, token, text, opens);
  }

  if (current?.text.trim()) words.push(finish(current));

  return words;
}

/**
 * The language and raw words of a whisper.cpp JSON transcript, with its clauses in a language written without spaces.
 * Throws on anything else.
 */
export function parseWhisperJson(json: unknown): { language?: string; words: RawWord[]; clauses?: RawWord[] } {
  const data = json as WhisperJson | null;

  if (!data || !Array.isArray(data.transcription)) {
    throw new Error('not a whisper.cpp JSON transcript (no "transcription" array)');
  }

  const segments = data.transcription.map((segment) => segment.tokens ?? []);
  const words = segments.flatMap((tokens) => tokenWords(tokens, opensWord));
  const language = typeof data.result?.language === 'string' ? data.result.language : undefined;

  return {
    ...(language === undefined ? {} : { language }),
    words,
    ...(language !== undefined &&
      UNSPACED.has(language) && { clauses: segments.flatMap((tokens) => tokenWords(tokens, opensClause)) }),
  };
}

function decoded(bytes: string): string {
  return Buffer.from(bytes, 'latin1').toString('utf8');
}

// UTF-8 bytes 80 to BF never start a character: such a token goes on with the one before it.
const CONTINUES = /^[\u0080-\u00bf]/;

function wholeCharacters(tokens: readonly WhisperToken[]): WhisperToken[] {
  const whole: Array<WhisperToken & { text: string }> = [];

  for (const token of tokens) {
    const text = typeof token.text === 'string' ? token.text : '';
    const last = whole.at(-1);

    if (!last || !CONTINUES.test(text)) {
      whole.push({ ...token, text });
      continue;
    }

    last.text += text;
    last.offsets = { from: last.offsets?.from, to: token.offsets?.to };
    last.t_dtw = token.t_dtw;
  }

  return whole.map((token) => ({ ...token, text: decoded(token.text) }));
}

/**
 * Reads the transcript file whisper.cpp wrote. Before 1.9 it cuts a character that spans several tokens into pieces that
 * are not UTF-8: the file is then read by the byte, and each character put back together.
 */
export function readWhisperJson(file: Buffer): ReturnType<typeof parseWhisperJson> {
  if (isUtf8(file)) return parseWhisperJson(JSON.parse(file.toString('utf8')));

  const data = JSON.parse(file.toString('latin1')) as WhisperJson;
  const transcription = data.transcription?.map(({ tokens = [] }) => ({ tokens: wholeCharacters(tokens) }));

  return parseWhisperJson({ ...data, transcription });
}
