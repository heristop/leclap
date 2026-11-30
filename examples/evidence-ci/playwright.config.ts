// Used by capture.sh: runs the spec next to this file, whatever testDir your own Playwright config sets.
import { defineConfig } from '@playwright/test';

export default defineConfig({ testDir: '.', testMatch: 'capture.spec.ts', workers: 1, reporter: 'line' });
