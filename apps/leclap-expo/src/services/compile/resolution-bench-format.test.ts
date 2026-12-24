import { benchLogLine, benchRowText } from './resolution-bench-format';
import type { BenchCaseResult } from './resolution-bench';

const ok: BenchCaseResult = {
  id: 'openh264-2160p-landscape',
  encoder: 'openh264',
  resolution: '2160p',
  orientation: 'landscape',
  expectedWidth: 3840,
  expectedHeight: 2160,
  outcome: 'ok',
  renderMs: 12_345,
  outputBytes: 3_145_728,
  probe: {
    codec: 'h264',
    profile: 'Constrained Baseline',
    level: '5.1',
    width: 3840,
    height: 2160,
    pixFmt: 'yuv420p',
    bitRate: null,
    fps: 30,
    durationSeconds: 5,
  },
  dimensionsMatch: true,
  memory: {
    source: 'proc-status',
    rssBeforeKb: 300_000,
    peakRssKb: 1_048_576,
    rssAfterKb: 310_000,
    processPeakKb: 1_100_000,
  },
};

describe('benchRowText', () => {
  it('summarises a successful case on one line', () => {
    expect(benchRowText(ok)).toBe('OK  12.3 s  3.0 MB  h264 L5.1 3840x2160  peak 1024 MB');
  });

  it('shows the first line of the error for a failed case', () => {
    const failed = {
      ...ok,
      outcome: 'error' as const,
      error: 'rc=-22\nUnsupported level',
      probe: null,
      renderMs: 800,
      outputBytes: null,
    };

    expect(benchRowText(failed)).toBe('FAIL  0.8 s  rc=-22 | Unsupported level');
  });

  it('says a crashed case was killed', () => {
    expect(benchRowText({ ...ok, outcome: 'crashed', renderMs: null, probe: null })).toBe(
      'KILLED  the app died while rendering'
    );
  });

  it('flags a wrong frame size and an unreadable memory', () => {
    const odd = {
      ...ok,
      dimensionsMatch: false,
      memory: { ...ok.memory, source: 'unavailable' as const, peakRssKb: null },
    };

    expect(benchRowText(odd)).toBe('OK  12.3 s  3.0 MB  h264 L5.1 3840x2160 (WRONG SIZE)  peak n/a');
  });
});

describe('benchLogLine', () => {
  it('is one greppable line per case', () => {
    expect(benchLogLine(ok)).toBe(
      'LECLAP_RESBENCH openh264-2160p-landscape=ok ms=12345 bytes=3145728 level=5.1 size=3840x2160 peakKb=1048576'
    );
  });

  it('carries a failure on one line', () => {
    const failed = {
      ...ok,
      outcome: 'error' as const,
      error: 'rc=-22\nUnsupported level',
      probe: null,
      outputBytes: null,
      renderMs: 800,
    };

    expect(benchLogLine(failed)).toBe(
      'LECLAP_RESBENCH openh264-2160p-landscape=error ms=800 peakKb=1048576 error=rc=-22 | Unsupported level'
    );
  });
});
