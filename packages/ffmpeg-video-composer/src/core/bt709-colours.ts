import { commandArgs, type Arg } from './bt709-command-args';

// Every video the engine writes is tagged BT.709, so every colour it draws has to be encoded with BT.709.
// FFmpeg does not do that on its own: drawbox, drawtext, pad, rotate and the color source turn an RGB colour
// into YCbCr with BT.601, and the RGB → YUV conversion it inserts for a PNG layer uses BT.601 too. A drawn
// #f96f99 then decodes as #ff7f99. FFmpeg 7.1+ adds a twist: it labels links with a colour matrix and
// converts between labels on its own, so the same graph converts differently on FFmpeg 6 / the WASM core and
// on FFmpeg 8 / the on-device engine.
//
// This pass, run on every command of a build (core/determinism/command-tap.ts), makes all of them agree:
//
// - Every video input enters the graph labelled "unknown", so no FFmpeg converts between matrices (a
//   recording is only ever re-labelled: its pixels stay as recorded) and every drawing filter uses BT.601.
// - A drawn colour is pre-compensated: the RGB that BT.601 encodes to the BT.709 encoding of the authored
//   colour. Colours outside what BT.601 can reach that way (pure primaries) are clamped to the nearest.
// - An image input (PNG, APNG, WebP, GIF, JPEG…, and an html caption track of PNG slides) is converted to YUV
//   with BT.709 as it enters, at full chroma, then labelled "unknown" like the rest. RGB work on it later
//   round-trips through BT.601 both ways. A grey matte read as data (`format=gray…` first) is left as it comes.
// - A look that models colour in RGB (lut3d, curves, colorbalance) or splits it (rgbashift) is wrapped in
//   explicit BT.709 conversions, so it reads and writes true RGB on every FFmpeg.
// - The graph's last node labels the frames BT.709 again (SegmentBuilder, VideoEditor, AnimationComposer).
//
// Only `scale`, `format` and `setparams` are added: all three are in the on-device LGPL build.

const UNKNOWN = 'setparams=colorspace=unknown';
// Images enter at full chroma (4:4:4): a small image the chain scales up keeps sharp colour edges, and the encoder
// subsamples once at the end. Alpha is kept only for formats that carry it.
const IMAGE_ENTRY = `format=rgba,scale=out_color_matrix=bt709:out_range=tv,format=yuva444p,${UNKNOWN}`;
const OPAQUE_IMAGE_ENTRY = `format=rgb24,scale=out_color_matrix=bt709:out_range=tv,format=yuv444p,${UNKNOWN}`;
const IMAGE = /\.(a?png|webp|gif|bmp|tiff?|jpe?g)$/i;
const OPAQUE_IMAGE = /\.(bmp|jpe?g)$/i;
// Demuxers that read images: a still loop (`-loop 1` binds to image2 only) or a declared image format.
const IMAGE_FORMAT = /^(image2|apng|gif|webp|\w+_pipe)$/;
const OPAQUE_FORMAT = /^(mjpeg|jpeg_pipe|bmp_pipe)$/;
// An html caption track: a concat list of PNG slides (editor/html/stage-caption-track.ts), unlike a concat of clips.
const CAPTION_TRACK = /\.ffconcat$/i;
// A grey matte read as data (the 16-bit field of a shaped iris): its levels are thresholds, never colours.
const GREY_DATA = /^\s*format=gray/;
const HEX = /^(#|0x)([0-9a-f]{6})([0-9a-f]{2})?(@.*)?$/i;
// The non-grey colour names of FFmpeg's table most likely in a template (case-insensitive, as FFmpeg reads
// them); any other name is drawn as FFmpeg encodes it.
const NAMED = Object.fromEntries(
  (
    'red ff0000 lime 00ff00 green 008000 blue 0000ff yellow ffff00 cyan 00ffff aqua 00ffff magenta ff00ff ' +
    'fuchsia ff00ff orange ffa500 purple 800080 pink ffc0cb gold ffd700 navy 000080 teal 008080 maroon 800000 ' +
    'olive 808000'
  )
    .split(' ')
    .flatMap((word, at, words) => (at % 2 ? [] : [[word, words[at + 1]]]))
);
const NAME = /^([a-z]+)(@.*|)$/i;

// The looks that model colour in RGB read the frame's BT.709 RGB through explicit conversions, the same on every
// FFmpeg, instead of whichever matrix an inserted conversion would pick for the unlabelled frame. rgbashift (the
// chromatic fx) moves the R and B planes apart, so its fringes are only true red and blue on BT.709 RGB.
const RGB_LOOKS = new Set(['lut3d', 'curves', 'colorbalance', 'rgbashift']);
const LOOK_IN = 'scale=in_color_matrix=bt709,format=gbrp';
const LOOK_OUT = `scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,${UNKNOWN}`;

// The options holding a colour, per drawing filter, and the position of the colour when given positionally.
// fade is left out on purpose: FFmpeg 7+ encodes its colour with BT.709 already (FFmpeg 6 with BT.601).
const COLOUR_OPTIONS: Readonly<Record<string, { keys: readonly string[]; at?: number }>> = {
  drawbox: { keys: ['color', 'c'], at: 4 },
  drawgrid: { keys: ['color', 'c'], at: 4 },
  drawtext: { keys: ['fontcolor', 'boxcolor', 'bordercolor', 'shadowcolor'] },
  color: { keys: ['color', 'c'], at: 0 },
  pad: { keys: ['color'], at: 4 },
  rotate: { keys: ['fillcolor', 'c'], at: 3 },
  fillborders: { keys: ['color'] },
  // A key colour is matched against frames in the same encoding as everything drawn.
  colorkey: { keys: ['color'], at: 0 },
  chromakey: { keys: ['color'], at: 0 },
  // Gradient backgrounds and fx lights: an RGBA source, encoded later by an inserted BT.601 conversion.
  gradients: { keys: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'] },
};

/** The RRGGBB a BT.601 encoder must be given so the result is the BT.709 encoding of `rrggbb`. */
export function bt601Compensated(rrggbb: string): string {
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(rrggbb.slice(at, at + 2), 16) / 255);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const cb = (b - y) / 1.8556;
  const cr = (r - y) / 1.5748;

  return [y + 1.402 * cr, y - 0.344136 * cb - 0.714136 * cr, y + 1.772 * cb]
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('');
}

// The graph with every quoted or escaped character blanked, at the same length: separators, labels and
// option names are then found only where FFmpeg reads them, never inside a drawtext text.
function structure(graph: string): string {
  let quoted = false;
  let out = '';

  for (let at = 0; at < graph.length; at++) {
    const char = graph[at];
    const escaped = !quoted && char === '\\';

    quoted = char === "'" ? !quoted : quoted;
    out += char === "'" || (!quoted && !escaped) ? char : '\0';

    if (escaped && at + 1 < graph.length) {
      out += '\0';
      at++;
    }
  }

  return out;
}

// A named colour as the hex FFmpeg reads it for that name, alpha kept.
function hexOf(colour: string): string {
  const name = NAME.exec(colour);
  const hex = name ? (NAMED[name[1].toLowerCase()] as string | undefined) : undefined;

  return hex && name ? `0x${hex}${name[2]}` : colour;
}

function compensated(raw: string): string | null {
  const quote = raw.startsWith("'") && raw.endsWith("'") && raw.length > 1 ? "'" : '';
  const match = HEX.exec(hexOf(quote ? raw.slice(1, -1) : raw));
  const rgb = match ? bt601Compensated(match[2]) : null;

  // A grey encodes the same under both matrices: it is left as written.
  if (!match || rgb === match[2].toLowerCase()) return null;

  return `${quote}${match[1]}${rgb}${match.slice(3, 5).join('')}${quote}`;
}

// [start, end) ranges of `text` split on `separator`, within [from, to).
function ranges(text: string, separator: RegExp, from: number, to: number): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  let start = from;

  for (const match of text.slice(from, to).matchAll(separator)) {
    found.push([start, from + match.index]);
    start = from + match.index + 1;
  }

  return [...found, [start, to]];
}

type Edit = [from: number, to: number, value: string];

interface FilterSpan {
  /** Where the filter starts and ends, labels excluded. */
  start: number;
  end: number;
  name: string;
  /** Where its options start, after `name=`. */
  options: number;
  /** True when the next filter of the graph follows it in the same chain, with no label in between. */
  chained: boolean;
}

// Every filter of the graph, found on its structure (quoted text blanked).
function filterSpans(shape: string): FilterSpan[] {
  return ranges(shape, /[,;]/g, 0, shape.length).map(([from, to]) => {
    const text = shape.slice(from, to);
    const labels = /^\s*(?:\[[^\]]*\]\s*)*/.exec(text)?.[0].length ?? 0;
    const end = to - (/(?:\s*\[[^\]]*\])*\s*$/.exec(text)?.[0].length ?? 0);
    const head = /^([A-Za-z0-9_]+)(?:@[\w.]+)?=?/.exec(text.slice(labels));

    return {
      start: from + labels,
      end,
      name: head?.[1] ?? '',
      options: from + labels + (head?.[0].length ?? 0),
      chained: shape[to] === ',' && end === to,
    };
  });
}

// The pre-compensated colour options of one drawing filter.
function colourEdits(graph: string, shape: string, filter: FilterSpan): Edit[] {
  const options = COLOUR_OPTIONS[filter.name] as (typeof COLOUR_OPTIONS)[string] | undefined;

  if (!options || filter.options === filter.start + filter.name.length) return [];

  const keyed = ranges(shape, /:/g, filter.options, filter.end).map(([from, to]) => {
    const key = /^([a-z_][a-z0-9_]*)=/.exec(shape.slice(from, to));

    return { from, to, key: key?.[1], valueAt: from + (key?.[0].length ?? 0) };
  });

  return keyed.flatMap(({ to, key, valueAt }, index) => {
    const positional = key === undefined && keyed.slice(0, index).every((option) => option.key === undefined);
    const wanted = key === undefined ? positional && index === options.at : options.keys.includes(key);
    const value = wanted ? compensated(graph.slice(valueAt, to)) : null;

    return value === null ? [] : [[valueAt, to, value] satisfies Edit];
  });
}

// The end of a tone-map: its last zscale and the tonemap and format filters right after it, within one chain.
function toneMapEnd(filters: readonly FilterSpan[], at: number): FilterSpan | null {
  const rest = filters.slice(at + 1);
  const chainLength = rest.findIndex((_filter, index) => !(index === 0 ? filters[at] : rest[index - 1]).chained);
  const chain = chainLength === -1 ? rest : rest.slice(0, chainLength);

  if (chain.some((filter) => filter.name === 'zscale')) return null;

  const formats = chain.findIndex((filter) => filter.name !== 'format' && filter.name !== 'tonemap');

  return [filters[at], ...chain.slice(0, formats === -1 ? chain.length : formats)].at(-1) ?? null;
}

// A tone-mapped leg leaves zscale tagged BT.709, which FFmpeg 7.1+ reads (drawtext encodes with it, an unlabelled
// input mixed with it is converted): it is labelled like every other input once the tone-map is done.
function toneMapEdits(filters: readonly FilterSpan[]): Edit[] {
  return filters.flatMap((filter, index) => {
    const end = filter.name === 'zscale' ? toneMapEnd(filters, index) : null;

    return end ? [[end.end, end.end, `,${UNKNOWN}`] satisfies Edit] : [];
  });
}

// Each run of RGB looks wrapped in explicit BT.709 conversions, once per run.
function lookEdits(filters: readonly FilterSpan[]): Edit[] {
  return filters.flatMap((filter, index) => {
    if (!RGB_LOOKS.has(filter.name)) return [];

    const previous = filters.at(index - 1);
    const opens = index === 0 || !previous?.chained || !RGB_LOOKS.has(previous.name);
    const closes = !filter.chained || !RGB_LOOKS.has(filters[index + 1]?.name ?? '');

    return [
      ...(opens ? [[filter.start, filter.start, `${LOOK_IN},`] satisfies Edit] : []),
      ...(closes ? [[filter.end, filter.end, `,${LOOK_OUT}`] satisfies Edit] : []),
    ];
  });
}

function applied(text: string, edits: readonly Edit[]): string {
  return [...edits]
    .sort(([a], [b]) => a - b)
    .reduceRight((out, [from, to, value]) => out.slice(0, from) + value + out.slice(to), text);
}

/** The graph with the colours of its drawing filters pre-compensated, and its looks run on BT.709 RGB. */
export function compensateGraphColours(graph: string): string {
  const shape = structure(graph);
  const filters = filterSpans(shape);

  const colours = filters.flatMap((filter) => colourEdits(graph, shape, filter));

  return applied(graph, [...colours, ...lookEdits(filters), ...toneMapEdits(filters)]);
}

interface Input {
  lavfi: boolean;
  /** A file a still or animated image is read from, and whether it can carry alpha. */
  image: 'alpha' | 'opaque' | null;
}

// An image by its extension (a URL's query or fragment aside), its declared demuxer or a still loop.
function named(file: string, test: RegExp): boolean {
  return test.test(file) || test.test(file.replace(/[?#].*$/, ''));
}

function imageKind(file: string, format: string, still: boolean): Input['image'] {
  if (format === 'concat' && named(file, CAPTION_TRACK)) return 'alpha';

  if (!named(file, IMAGE) && !IMAGE_FORMAT.test(format) && !still) return null;

  return named(file, OPAQUE_IMAGE) || OPAQUE_FORMAT.test(format) ? 'opaque' : 'alpha';
}

// What a video input passes through as it enters a graph; null to leave it be (a lavfi source is already
// unlabelled; an HDR leg starts with zscale, which reads the source's own matrix).
function entryFor(input: Input | undefined, toneMapped: boolean): string | null {
  if (!input || input.lavfi || toneMapped) return null;

  if (input.image) return input.image === 'opaque' ? OPAQUE_IMAGE_ENTRY : IMAGE_ENTRY;

  return UNKNOWN;
}

// The inputs any leg of which reaches zscale: an HDR leg reads the source's own matrix, so every reference to
// such an input is left as it comes (keep windows trim the clip once per leg before joining them for zscale).
interface Chain {
  inputs: string[];
  outputs: string[];
  zscale: boolean;
}

function labelsOf(text: string | undefined): string[] {
  return text?.match(/\[[^\]]*\]/g) ?? [];
}

// Every pad that leads, through the chains that consume it, to a zscale: the inputs of a zscale chain, then the
// inputs of every chain one of whose outputs already leads there. One pass over the graph, walked back from each
// zscale, so a transition assembly of N sections stays linear (walking forward from every input was cubic).
function padsReachingZscale(chains: readonly Chain[]): Set<string> {
  const producers = new Map<string, Chain[]>();

  for (const chain of chains) {
    for (const output of chain.outputs) producers.set(output, [...(producers.get(output) ?? []), chain]);
  }

  const pending = chains.filter((chain) => chain.zscale);
  const queued = new Set(pending);
  const reaching = new Set<string>();

  for (let chain = pending.pop(); chain; chain = pending.pop()) {
    for (const input of chain.inputs.filter((pad) => !reaching.has(pad))) {
      reaching.add(input);

      for (const producer of (producers.get(input) ?? []).filter((found) => !queued.has(found))) {
        queued.add(producer);
        pending.push(producer);
      }
    }
  }

  return reaching;
}

function toneMappedInputs(shape: string): Set<string> {
  const chains = shape.split(';').map((chain) => ({
    inputs: labelsOf(/^\s*((?:\[[^\]]*\]\s*)*)/.exec(chain)?.[1]),
    outputs: labelsOf(/((?:\[[^\]]*\]\s*)*)$/.exec(chain)?.[1]),
    zscale: /(?:^|[,\]])\s*zscale\b/.test(chain),
  }));
  const reaching = padsReachingZscale(chains);

  return new Set(labelsOf(shape).filter((label) => /^\[\d+:v\]$/.test(label) && reaching.has(label)));
}

function withComplexEntries(graph: string, inputs: readonly Input[]): string {
  const shape = structure(graph);
  const entries: string[] = [];
  let body = '';
  let last = 0;

  const toneMapped = toneMappedInputs(shape);

  for (const match of shape.matchAll(/\[(\d+):v\]/g)) {
    const data = GREY_DATA.test(shape.slice(match.index + match[0].length));
    const entry = data ? null : entryFor(inputs[Number(match[1])], toneMapped.has(match[0]));

    if (entry === null) continue;

    const label = `[bt709.${entries.length}]`;

    entries.push(`${match[0]}${entry}${label}`);
    body += graph.slice(last, match.index) + label;
    last = match.index + match[0].length;
  }

  return entries.length === 0 ? graph : `${entries.join(';')};${body}${graph.slice(last)}`;
}

interface Command {
  inputs: Input[];
  /** A `-loop 1` waiting for the next `-i`. */
  still: boolean;
  edits: Array<[Arg, string]>;
  vf?: Arg;
  vfInput: number;
}

// What the pass reads from each `<flag> <value>` pair.
const FLAGS: Readonly<Record<string, (read: Command, value: Arg, format: string) => void>> = {
  '-i': (read, value, format) => {
    read.inputs.push({ lavfi: format === 'lavfi', image: imageKind(value.value, format, read.still) });
    read.still = false;

    if (format === 'lavfi') read.edits.push([value, compensateGraphColours(value.value)]);
  },
  '-loop': (read, value) => (read.still = value.value !== '0'),
  '-map': (read, value) => {
    if (/^\d+:v$/.test(value.value)) read.vfInput = parseInt(value.value, 10);
  },
  '-vf': (read, value) => (read.vf = value),
  '-filter:v': (read, value) => (read.vf = value),
  '-filter_complex': (read, value) =>
    read.edits.push([value, withComplexEntries(compensateGraphColours(value.value), read.inputs)]),
  '-lavfi': (read, value) =>
    read.edits.push([value, withComplexEntries(compensateGraphColours(value.value), read.inputs)]),
};

// The `-f` that applies to the next `-i`.
function formatAfter(flag: string, value: string, format: string): string {
  if (flag === '-f') return value;

  return flag === '-i' ? '' : format;
}

function readCommand(args: readonly Arg[]): Command {
  const read: Command = { inputs: [], still: false, edits: [], vfInput: 0 };
  let format = '';

  for (const [at, arg] of args.slice(0, -1).entries()) {
    FLAGS[arg.value]?.(read, args[at + 1], format);
    format = formatAfter(arg.value, args[at + 1].value, format);
  }

  return read;
}

/**
 * The command with its drawn colours and its inputs set up for a BT.709 output (see the top of this file).
 * Not idempotent: run it once per command (the command tap keeps nested taps from running it twice).
 */
export function encodeBt709Colours(command: string): string {
  const read = readCommand(commandArgs(command));
  const chain = read.vf ? compensateGraphColours(read.vf.value) : '';
  const entry = read.vf ? entryFor(read.inputs[read.vfInput], /(?:^|[,;\]])\s*zscale\b/.test(chain)) : null;
  const edits = read.vf
    ? [...read.edits, [read.vf, entry === null ? chain : `${entry},${chain}`] as [Arg, string]]
    : read.edits;

  return edits
    .filter(([arg, value]) => value !== arg.value)
    .sort(([a], [b]) => b.start - a.start)
    .reduce((text, [arg, value]) => {
      const raw = text.slice(arg.start, arg.end);
      const quote = raw === `"${arg.value}"` ? '"' : '';

      if (!quote && raw !== arg.value) return text;

      return `${text.slice(0, arg.start)}${quote}${value}${quote}${text.slice(arg.end)}`;
    }, command);
}
