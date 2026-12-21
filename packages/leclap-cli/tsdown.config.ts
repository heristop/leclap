import { defineConfig } from 'tsdown';

// External: the core lib (imported from its built dist) + CLI runtime deps + node builtins — never
// bundled, so npm's installer brings them in.
const external = [
  'ffmpeg-video-composer',
  'ffmpeg-video-composer/samples',
  '@clack/prompts',
  'citty',
  'picocolors',
  'reflect-metadata',
  'child_process',
  'node:child_process',
  'fs',
  'node:fs',
  'fs/promises',
  'node:fs/promises',
  'path',
  'node:path',
  'os',
  'node:os',
  'url',
  'node:url',
  'util',
  'node:util',
];

// The JSON Schemas of the evidence files (leclap.config.json and a content file), generated in the creative kit
// from the engine's own schemas. The kit is private, so the published CLI carries the build's copy: a consumer
// writes `"$schema": "./node_modules/@leclap/cli/schemas/evidence.config.schema.json"`.
const EVIDENCE_SCHEMAS = ['config', 'content'].map(
  (name) => `../leclap-creative-kit/src/templates/evidence/evidence.${name}.schema.json`
);

export default defineConfig([
  // CLI entry — shebang so the `leclap` bin runs directly.
  {
    entry: ['src/index.ts'],
    format: ['esm'],
    outExtensions: () => ({ js: '.js' }),
    dts: false,
    sourcemap: true,
    clean: true,
    outDir: 'dist',
    target: 'es2024',
    platform: 'node',
    banner: { js: '#!/usr/bin/env node' },
    copy: [
      { from: EVIDENCE_SCHEMAS, to: 'schemas' },
      { from: 'assets/attach-github.js', to: 'dist/assets' },
    ],
    deps: { onlyBundle: false, neverBundle: external },
  },
]);
