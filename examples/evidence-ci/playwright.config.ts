// Deprecated since @leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor.
// Used by capture.sh: runs the spec next to this file, whatever testDir your own Playwright config sets.
import { defineConfig } from '@playwright/test';

export default defineConfig({ testDir: '.', testMatch: 'capture.spec.ts', workers: 1, reporter: 'line' });
