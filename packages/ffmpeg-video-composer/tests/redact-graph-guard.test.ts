import { describe, expect, it } from 'vitest';
import { assertNoCutaways, assertRedactedGraph } from '@/editor/utils/redact-guard';

// The structural check: the raw clip stream feeds the redact chain only.

const REDACT = '[1:v]split=2[rd_base][rd_t0];[rd_t0]crop=4:4:0:0[rd_p0];[rd_base][rd_p0]overlay=0:0[rd_src]';
const run = (graph: string): void => assertRedactedGraph(`-i a -filter_complex "${graph}" -map [out]`, '1:v', 'shot');

describe('assertRedactedGraph', () => {
  it('accepts a graph whose only raw reader is the redact chain', () => {
    expect(() => run(`${REDACT};[rd_src]scale=10:10[out]`)).not.toThrow();
  });

  it('accepts the footage graph time edits reading the raw clip', () => {
    expect(() =>
      run(
        '[1:v]trim=start=0:end=1,setpts=PTS-STARTPTS[fk0v];[fk0v]split=2[rd_base][rd_t0];[rd_t0]crop=4:4:0:0[rd_p0];[rd_base][rd_p0]overlay=0:0[out]'
      )
    ).not.toThrow();
  });

  it('accepts the single-window footage leg', () => {
    expect(() =>
      run(
        '[1:v]trim=start=0:end=1,setpts=PTS-STARTPTS[fkv];[fkv]split=2[rd_base][rd_t0];[rd_t0]crop=4:4:0:0[rd_p0];[rd_base][rd_p0]overlay=0:0[out]'
      )
    ).not.toThrow();
  });

  it('refuses a linear chain that scales or pads before the redact', () => {
    expect(() => assertRedactedGraph('-vf "scale=640:360,split=2[rd_base][rd_t0]"', '1:v', 'shot')).toThrow(/before/);
    expect(() => assertRedactedGraph('-vf "pad=640:360,split=2[rd_base][rd_t0]"', '1:v', 'shot')).toThrow(/before/);
  });

  it('refuses a raw-clip reader that only mentions a time-edit label', () => {
    expect(() => run(`${REDACT};[1:v][fkv]overlay=0:0[leak];[rd_src]null[out]`)).toThrow(
      /\[redact_unavailable\].*unredacted/
    );
  });

  it('refuses a second leg that reads the raw clip', () => {
    expect(() => run(`${REDACT};[1:v]scale=10:10[leak];[rd_src]null[out]`)).toThrow(
      /\[redact_unavailable\].*unredacted/
    );
  });

  it('refuses a graph without the redact chain', () => {
    expect(() => run('[1:v]scale=10:10[out]')).toThrow(/\[redact_unavailable\]/);
  });

  it('refuses two legs sharing the redacted pad', () => {
    expect(() => run(`${REDACT};[rd_src]null[a];[rd_src]null[b]`)).toThrow(/more than one graph leg/);
  });

  it('accepts a linear chain carrying the redact, and refuses one without', () => {
    expect(() => assertRedactedGraph('-vf "split=2[rd_base][rd_t0]"', '1:v', 'shot')).not.toThrow();
    expect(() => assertRedactedGraph('-vf "scale=1:1"', '1:v', 'shot')).toThrow(/\[redact_unavailable\]/);
  });

  it('accepts the redact reading the raw clip alias or the tone-mapped leg', () => {
    expect(() =>
      run('[bt709.0]split=2[rd_base][rd_t0];[rd_t0]crop=4:4:0:0[rd_p0];[rd_base][rd_p0]overlay=0:0[out]')
    ).not.toThrow();
    expect(() =>
      run(
        '[1:v]trim=start=0:end=1[fkv];[fkv]zscale=t=linear[ftm];[ftm]split=2[rd_base][rd_t0];[rd_t0]crop=4:4:0:0[rd_p0];[rd_base][rd_p0]overlay=0:0[out]'
      )
    ).not.toThrow();
  });

  it('refuses a scale reading a time-edit pad before the redact', () => {
    const redact = '[fm]split=2[rd_base][rd_t0];[rd_t0]crop=4:4:0:0[rd_p0];[rd_base][rd_p0]overlay=0:0[out]';

    expect(() => run(`[1:v]trim=start=0:end=1[fkv];[fkv]scale=640:360,crop=640:360[fm];${redact}`)).toThrow(
      /\[redact_unavailable\]/
    );
    expect(() =>
      run(`[1:v]trim=start=0:end=1[fkv];[fkv]zscale=t=linear[ftm];[ftm]scale=640:360[fm];${redact}`)
    ).toThrow(/\[redact_unavailable\]/);
  });

  it('refuses an overlay reading a time-edit pad before the redact', () => {
    const redact = '[co0]split=2[rd_base][rd_t0];[rd_t0]crop=4:4:0:0[rd_p0];[rd_base][rd_p0]overlay=0:0[out]';

    expect(() => run(`[1:v]trim=start=0:end=1[fkv];[fkv][2:v]overlay=0:0[co0];${redact}`)).toThrow(
      /\[redact_unavailable\]/
    );
  });

  it('refuses a linear chain that crops, zooms or rotates before the redact', () => {
    for (const filter of ['crop=10:10', 'zoompan=z=2', 'rotate=1', 'transpose=1']) {
      expect(() => assertRedactedGraph(`-vf "${filter},split=2[rd_base][rd_t0]"`, '1:v', 'shot')).toThrow(/before/);
    }
  });
});

describe('assertNoCutaways', () => {
  it('passes without cutaways and refuses with one, naming it', () => {
    expect(() => assertNoCutaways('shot', undefined)).not.toThrow();
    expect(() => assertNoCutaways('shot', [])).not.toThrow();
    expect(() => assertNoCutaways('shot', [{ url: 'broll.mp4', at: 1, duration: 1 }])).toThrow(
      /\[redact_unavailable\].*broll\.mp4/
    );
  });
});
