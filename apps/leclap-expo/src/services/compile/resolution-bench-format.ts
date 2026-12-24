import type { BenchCaseResult } from './resolution-bench';

// Text for the bench screen's rows and for the one greppable log line per case.

const oneLine = (text: string): string => text.split('\n').filter(Boolean).join(' | ');

const seconds = (ms: number | null): string => (ms === null ? '' : `${(ms / 1000).toFixed(1)} s`);

const megabytes = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function probeText(result: BenchCaseResult): string {
  const { probe } = result;

  if (!probe) return result.probeError ? `no probe: ${oneLine(result.probeError)}` : '';

  const level = probe.level ? ` L${probe.level}` : '';
  const size = probe.width && probe.height ? ` ${probe.width}x${probe.height}` : '';
  const wrong = result.dimensionsMatch === false ? ' (WRONG SIZE)' : '';

  return `${probe.codec ?? '?'}${level}${size}${wrong}`;
}

export function benchRowText(result: BenchCaseResult): string {
  if (result.outcome === 'crashed') return 'KILLED  the app died while rendering';

  if (result.outcome === 'error') {
    return ['FAIL', seconds(result.renderMs), oneLine(result.error ?? '')].filter(Boolean).join('  ');
  }

  const peak = result.memory.peakRssKb === null ? 'n/a' : `${Math.round(result.memory.peakRssKb / 1024)} MB`;

  return [
    'OK',
    seconds(result.renderMs),
    result.outputBytes === null ? '' : megabytes(result.outputBytes),
    probeText(result),
    `peak ${peak}`,
  ]
    .filter(Boolean)
    .join('  ');
}

export function benchLogLine(result: BenchCaseResult): string {
  const parts = [`LECLAP_RESBENCH ${result.id}=${result.outcome}`];

  if (result.renderMs !== null) parts.push(`ms=${result.renderMs}`);

  if (result.outputBytes !== null) parts.push(`bytes=${result.outputBytes}`);

  if (result.probe?.level) parts.push(`level=${result.probe.level}`);

  if (result.probe?.width && result.probe.height) parts.push(`size=${result.probe.width}x${result.probe.height}`);

  if (result.memory.peakRssKb !== null) parts.push(`peakKb=${result.memory.peakRssKb}`);

  if (result.error) parts.push(`error=${oneLine(result.error)}`);

  return parts.join(' ');
}
