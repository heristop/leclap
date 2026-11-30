import { defineConfig } from 'vitest/config';
import base from './vitest.config';

// Performance probes (tests/perf/*.probe.ts): scaling and repeated-render memory measurements, kept out of the
// unit suite because they print timings rather than assert them. Run with `pnpm perf:probe [file]`; see
// .agents/skills/engine-performance/SKILL.md. The base config is spread, not merged: mergeConfig concatenates
// arrays, which would add the unit glob to `include`.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['tests/perf/**/*.probe.ts'],
    testTimeout: 600_000,
    hookTimeout: 120_000,
    pool: 'forks',
    execArgv: ['--expose-gc'],
    env: { ...base.test?.env, LECLAP_LOG_LEVEL: 'silent' },
  },
});
