import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';

// Performance probes (tests/perf/*.probe.ts): scaling and repeated-render memory measurements, kept out of the
// unit suite because they print timings rather than assert them. Run with `pnpm perf:probe [file]`; see
// .agents/skills/engine-performance/SKILL.md.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      include: ['tests/perf/**/*.probe.ts'],
      testTimeout: 600_000,
      hookTimeout: 120_000,
      pool: 'forks',
      execArgv: ['--expose-gc'],
      env: { LECLAP_LOG_LEVEL: 'silent' },
    },
  })
);
