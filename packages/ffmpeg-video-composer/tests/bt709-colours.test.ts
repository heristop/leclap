import { describe, expect, it } from 'vitest';
import { bt601Compensated, compensateGraphColours, encodeBt709Colours } from '@/core/bt709-colours';
import { parseCommand } from '@/platform/ffmpeg/parse-command';

// The command pass behind BT.709 output (core/bt709-colours.ts). The real renders that measure the
// decoded colours live in colour-accuracy-render.test.ts; these pin the rewriting itself.

const ENTRY = 'setparams=colorspace=unknown';
const IMAGE_ENTRY = `format=rgba,scale=out_color_matrix=bt709:out_range=tv,format=yuva444p,${ENTRY}`;
const OPAQUE_ENTRY = `format=rgb24,scale=out_color_matrix=bt709:out_range=tv,format=yuv444p,${ENTRY}`;

function graphOf(command: string, flag = '-filter_complex'): string {
  const args = parseCommand(command);

  return args[args.indexOf(flag) + 1];
}

describe('bt601Compensated', () => {
  it('gives the RGB that BT.601 encodes to the BT.709 encoding of the colour', () => {
    expect(bt601Compensated('f96f99')).toBe('ed5e99');
    expect(bt601Compensated('9298fb')).toBe('9392f7');
  });

  it('leaves greys alone: both matrices agree on them', () => {
    for (const grey of ['000000', '808080', 'ffffff', '141416']) expect(bt601Compensated(grey)).toBe(grey);
  });

  it('clamps a colour BT.601 cannot reach that way to the nearest', () => {
    expect(bt601Compensated('ff0000')).toBe('e90002');
  });
});

describe('compensateGraphColours', () => {
  it('rewrites the colour options of the drawing filters, keeping prefix, quotes, alpha and labels', () => {
    const graph =
      "[0:v]drawbox=x=1:y=2:w=3:h=4:color='#f96f99@0.5':t=fill,drawtext=text='hi':fontcolor=0xf96f99:" +
      "boxcolor='#9298fb'[a];color=c=#f96f99:s=64x64[b];[a]pad=w=8:h=8:color=0xf96f99cc[c]";

    expect(compensateGraphColours(graph)).toBe(
      "[0:v]drawbox=x=1:y=2:w=3:h=4:color='#ed5e99@0.5':t=fill,drawtext=text='hi':fontcolor=0xed5e99:" +
        "boxcolor='#9392f7'[a];color=c=#ed5e99:s=64x64[b];[a]pad=w=8:h=8:color=0xed5e99cc[c]"
    );
  });

  it('rewrites positional colours', () => {
    expect(compensateGraphColours('drawbox=10:10:20:20:#f96f99:fill,pad=8:8:0:0:#f96f99')).toBe(
      'drawbox=10:10:20:20:#ed5e99:fill,pad=8:8:0:0:#ed5e99'
    );
  });

  it('never touches text, named greys, fade or other filters', () => {
    const graph =
      String.raw`drawtext=text='fontcolor=#f96f99\: color=#f96f99':fontcolor=white,fade=t=in:d=1:color=#f96f99,` +
      'hue=s=0,drawbox=color=white@0.4';

    expect(compensateGraphColours(graph)).toBe(graph);
  });
});

describe('encodeBt709Colours', () => {
  it('un-labels every video input of a complex graph and converts image inputs with BT.709', () => {
    const command =
      '-y -i "/tmp/a b,c/[x]/before.webm" -itsoffset 0.1 -i /b/html-1.apng -f lavfi -i color=c=#f96f99:s=8x8 ' +
      '-filter_complex "[0:v]scale=8:8[m];[m][1:v]overlay=0:0[o];[o][2:v]overlay[ctag]" -map [ctag] out.mp4';
    const args = parseCommand(encodeBt709Colours(command));

    expect(args).toContain('color=c=#ed5e99:s=8x8');
    expect(args).toContain('/tmp/a b,c/[x]/before.webm');
    expect(graphOf(encodeBt709Colours(command))).toBe(
      `[0:v]${ENTRY}[bt709.0];[1:v]${IMAGE_ENTRY}[bt709.1];` +
        '[bt709.0]scale=8:8[m];[m][bt709.1]overlay=0:0[o];[o][2:v]overlay[ctag]'
    );
  });

  it('un-labels the mapped input of a -vf chain, or converts it when it is an image', () => {
    const video = '-f lavfi -i anullsrc -i clip.mp4 -vf "drawbox=color=#f96f99" -map 1:v out.mp4';
    const image = '-loop 1 -i photo.JPG -vf "scale=8:8" out.mp4';

    expect(graphOf(encodeBt709Colours(video), '-vf')).toBe(`${ENTRY},drawbox=color=#ed5e99`);
    expect(graphOf(encodeBt709Colours(image), '-vf')).toBe(`${OPAQUE_ENTRY},scale=8:8`);
  });

  it('leaves a lavfi source and an HDR leg (zscale reads the source matrix) as they come', () => {
    const lavfi = '-f lavfi -i anullsrc -f lavfi -i color=c=black -vf "scale=8:8" -map 1:v out.mp4';
    const hdr = '-i hdr.mov -filter_complex "[0:v]zscale=t=linear,format=gbrpf32le[h]" -map [h] out.mp4';
    const labelled = hdr.replace('gbrpf32le[h]', `gbrpf32le,${ENTRY}[h]`);

    expect(encodeBt709Colours(lavfi)).toBe(lavfi);
    expect(encodeBt709Colours(hdr)).toBe(labelled);
  });

  it('leaves a command without graphs untouched, quoting and spacing included', () => {
    const command = ' -y -i  "a b.mp4" -c copy -movflags +faststart out.mp4 ';

    expect(encodeBt709Colours(command)).toBe(command);
  });
});

describe('looks', () => {
  const IN = 'scale=in_color_matrix=bt709,format=gbrp';
  const OUT = `scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,${ENTRY}`;

  it('wraps a run of RGB looks in explicit BT.709 conversions, once per run', () => {
    expect(compensateGraphColours("fps=30,colorbalance=bs=0.05,lut3d=file='a.cube',vignette")).toBe(
      `fps=30,${IN},colorbalance=bs=0.05,lut3d=file='a.cube',${OUT},vignette`
    );
  });

  it('keeps labels outside the wrap and closes a run at the end of its chain', () => {
    expect(compensateGraphColours('[a]curves=preset=vintage[b];[b]lut3d=file=x.cube')).toBe(
      `[a]${IN},curves=preset=vintage,${OUT}[b];[b]${IN},lut3d=file=x.cube,${OUT}`
    );
  });

  it('runs the chromatic split on BT.709 RGB, wrapping its rgbashift steps once', () => {
    const steps =
      "rgbashift=rh=-4:rv=0:bh=4:bv=0:edge=smear:enable='between(t,0.98,1.02)'," +
      "rgbashift=rh=-2:rv=0:bh=2:bv=0:edge=smear:enable='between(t,1.02,1.08)'";

    expect(compensateGraphColours(`[t]crop=w=100:h=50,${steps},format=yuva420p[ca]`)).toBe(
      `[t]crop=w=100:h=50,${IN},${steps},${OUT},format=yuva420p[ca]`
    );
  });
});

describe('review round 1', () => {
  it('leaves every reference to an input alone when any of its legs reaches zscale (HDR keep windows)', () => {
    const graph =
      '[0:v]trim=start=0.5:end=1.5,setpts=PTS-STARTPTS[fk0];[0:v]trim=start=3:end=4,setpts=PTS-STARTPTS[fk1];' +
      '[fk0][fk1]concat=n=2:v=1:a=0[fkv];[fkv]zscale=t=linear:npl=100,format=gbrpf32le,tonemap=hable[ftm];' +
      '[ftm]scale=320:180[out]';
    const command = `-y -i hdr.mp4 -filter_complex "${graph}" -map [out] out.mp4`;

    expect(encodeBt709Colours(command)).toBe(command.replace('tonemap=hable[ftm]', `tonemap=hable,${ENTRY}[ftm]`));
  });

  it('still un-labels the other inputs of a graph that tone-maps one', () => {
    const graph = '[0:v]zscale=t=linear,tonemap=hable[h];[h][1:v]overlay[out]';
    const command = `-y -i hdr.mp4 -i clip.mp4 -filter_complex "${graph}" -map [out] out.mp4`;

    expect(graphOf(encodeBt709Colours(command))).toBe(
      `[1:v]${ENTRY}[bt709.0];[0:v]zscale=t=linear,tonemap=hable,${ENTRY}[h];[h][bt709.0]overlay[out]`
    );
  });

  it('compensates a key colour, matched against frames encoded like everything drawn', () => {
    expect(compensateGraphColours('colorkey=color=0x00ff00:similarity=0.1,chromakey=#f96f99')).toBe(
      'colorkey=color=0x14ff08:similarity=0.1,chromakey=#ed5e99'
    );
  });

  it('compensates the stops of a gradients source', () => {
    expect(compensateGraphColours('gradients=s=64x64:c0=#f96f99:c1=0x9298fb:c7=#808080:d=1')).toBe(
      'gradients=s=64x64:c0=#ed5e99:c1=0x9392f7:c7=#808080:d=1'
    );
  });
});

describe('review round 2', () => {
  it('labels a tone-mapped leg unknown after its last zscale and format', () => {
    const tonemap =
      'zscale=t=linear,format=gbrpf32le,zscale=p=bt709,tonemap=hable,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';

    expect(compensateGraphColours(`[0:v]${tonemap}[ftm];[ftm]drawbox=c=white`)).toBe(
      `[0:v]${tonemap},${ENTRY}[ftm];[ftm]drawbox=c=white`
    );
  });

  it('runs on a command whose trusted raw filter holds the label text, and only skips its own output', () => {
    const command = '-y -i clip.mp4 -vf "scale=8:8,setparams=colorspace=unknown,drawbox=color=#f96f99" -map 0:v o.mp4';

    expect(graphOf(encodeBt709Colours(command), '-vf')).toBe(
      `${ENTRY},scale=8:8,setparams=colorspace=unknown,drawbox=color=#ed5e99`
    );
  });
});

describe('final review 2', () => {
  it('is not switched off by a drawn text reading like its own entry label', () => {
    const command =
      '-y -i clip.mp4 -filter_complex "[0:v]drawtext=text=\'[bt709.0]\':fontcolor=#f96f99[o]" -map [o] o.mp4';

    expect(graphOf(encodeBt709Colours(command))).toBe(
      `[0:v]${ENTRY}[bt709.0];[bt709.0]drawtext=text='[bt709.0]':fontcolor=#ed5e99[o]`
    );
  });

  it('is not switched off by a hand-built -vf that starts with its own entry', () => {
    const command = `-y -i clip.mp4 -vf "${ENTRY},drawbox=color=#f96f99" -map 0:v o.mp4`;

    expect(graphOf(encodeBt709Colours(command), '-vf')).toBe(`${ENTRY},${ENTRY},drawbox=color=#ed5e99`);
  });

  it('compensates the named colours FFmpeg reads, keeping alpha, and leaves named greys alone', () => {
    expect(compensateGraphColours('drawbox=c=red@0.5:t=fill,drawtext=text=a:fontcolor=Orange:boxcolor=white')).toBe(
      'drawbox=c=0xe90002@0.5:t=fill,drawtext=text=a:fontcolor=0xf6a708:boxcolor=white'
    );
    expect(compensateGraphColours("color=c='Magenta':s=8x8")).toBe(`color=c='0x${bt601Compensated('ff00ff')}':s=8x8`);
  });

  it('takes an input for an image by its declared type, a query string or a still loop, not only its extension', () => {
    const vf = (input: string) => graphOf(encodeBt709Colours(`-y ${input} -vf "scale=8:8" -map 0:v o.mp4`), '-vf');

    expect(vf('-i https://cdn.example/logo.png?v=2')).toBe(`${IMAGE_ENTRY},scale=8:8`);
    expect(vf('-i https://cdn.example/photo.jpg#top')).toBe(`${OPAQUE_ENTRY},scale=8:8`);
    expect(vf('-loop 1 -i /tmp/staged/asset-3')).toBe(`${IMAGE_ENTRY},scale=8:8`);
    expect(vf('-f png_pipe -i pipe:0')).toBe(`${IMAGE_ENTRY},scale=8:8`);
    expect(vf('-f jpeg_pipe -i pipe:0')).toBe(`${OPAQUE_ENTRY},scale=8:8`);
    expect(vf('-i /tmp/staged/clip')).toBe(`${ENTRY},scale=8:8`);
  });
});

describe('batch 4 review', () => {
  const vf = (input: string) => graphOf(encodeBt709Colours(`-y ${input} -vf "scale=8:8" -map 0:v o.mp4`), '-vf');

  it('converts an html caption track (a concat list of PNG slides) with BT.709, not a concat of clips', () => {
    expect(vf('-f concat -safe 0 -i /b/captions-0123456789abcdef.ffconcat')).toBe(`${IMAGE_ENTRY},scale=8:8`);
    expect(vf('-f concat -safe 0 -auto_convert 1 -i /b/segments.txt')).toBe(`${ENTRY},scale=8:8`);
  });

  it('keeps an image entry at full chroma, so a small image scaled up keeps sharp colour edges', () => {
    expect(IMAGE_ENTRY).toContain('format=yuva444p');
    expect(vf('-i /a/emoji.png')).toBe(`${IMAGE_ENTRY},scale=8:8`);
  });

  it('leaves a grey matte read as data (a 16-bit iris field) as it comes: no 8-bit, tv-range conversion', () => {
    const command =
      '-y -i a.mp4 -loop 1 -framerate 30 -t 1 -i /b/iris-star-0a1b2c3d.png ' +
      '-filter_complex "[1:v]format=gray16le,setsar=1[m];[0:v][m]alphamerge[o]" -map [o] o.mp4';

    expect(graphOf(encodeBt709Colours(command))).toBe(
      `[0:v]${ENTRY}[bt709.0];[1:v]format=gray16le,setsar=1[m];[bt709.0][m]alphamerge[o]`
    );
  });
});

describe('scaling', () => {
  // The transition assembly chains one xfade per section: [0:v][1:v]xfade[x1];[x1][2:v]xfade[x2];… Finding which
  // inputs reach a zscale walked the rest of the chain from every input, rescanning every chain at each step (cubic
  // in the section count: ~20 s of a 400-section dry-run compile). One pass over the graph keeps it linear.
  // Shaped like VideoEditor's assembly: a fit chain per input, the xfade chain, and the audio crossfades beside it.
  function xfadeChain(count: number, toneMapped: boolean): string {
    const fit = Array.from({ length: count }, (_, at) => `[${at}:v]scale=8:8,setsar=1[vs${at}]`);
    const audio = Array.from({ length: count }, (_, at) => `[${at}:a]anull[as${at}]`);
    const chains = [...fit, ...audio, '[vs0]null[x0]', '[as0]anull[a0]'];

    for (let at = 1; at < count; at++) {
      chains.push(`[x${at - 1}][vs${at}]xfade=offset=${at}[x${at}]`, `[a${at - 1}][as${at}]acrossfade[a${at}]`);
    }

    chains.push(`[x${count - 1}]${toneMapped ? 'zscale=t=bt709' : 'null'}[out]`);

    return chains.join(';');
  }

  function command(count: number, toneMapped: boolean): string {
    const inputs = Array.from({ length: count }, (_, at) => `-i c${at}.mp4`).join(' ');

    return `-y ${inputs} -filter_complex "${xfadeChain(count, toneMapped)}" -map [out] out.mp4`;
  }

  it('labels a 600-input transition chain in well under a second', () => {
    const started = performance.now();
    const plain = graphOf(encodeBt709Colours(command(600, false)));
    const toneMapped = graphOf(encodeBt709Colours(command(600, true)));

    expect(performance.now() - started).toBeLessThan(1000);
    expect(plain).toContain('[599:v]setparams=colorspace=unknown[bt709.599]');
    // Every input reaches the closing zscale, so none takes an entry label.
    expect(toneMapped).not.toContain('[bt709.');
  });

  it('keeps the labels of a chain that never reaches a zscale', () => {
    const graph = graphOf(encodeBt709Colours(command(3, false)));

    expect(graph).toBe(
      `[0:v]${ENTRY}[bt709.0];[1:v]${ENTRY}[bt709.1];[2:v]${ENTRY}[bt709.2];` +
        '[bt709.0]scale=8:8,setsar=1[vs0];[bt709.1]scale=8:8,setsar=1[vs1];[bt709.2]scale=8:8,setsar=1[vs2];' +
        '[0:a]anull[as0];[1:a]anull[as1];[2:a]anull[as2];[vs0]null[x0];[as0]anull[a0];' +
        '[x0][vs1]xfade=offset=1[x1];[a0][as1]acrossfade[a1];[x1][vs2]xfade=offset=2[x2];[a1][as2]acrossfade[a2];' +
        '[x2]null[out]'
    );
  });
});
