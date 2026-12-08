import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/server';

import type { McpConfig } from './config.js';
import { registerGetTemplateSchema } from './tools/getTemplateSchema.js';
import { registerCompose } from './tools/composeVideo.js';
import { registerMediaAnalysis } from './tools/media-analysis.js';
import { registerGetCapabilities } from './tools/getCapabilities.js';
import { registerValidateTemplate } from './tools/validateTemplate.js';
import { registerEditTemplate } from './tools/editTemplate.js';
import { registerSamples } from './tools/samples.js';
import { registerComposeGuide } from './prompts/composeGuide.js';
import { registerInspectTools } from './tools/inspectTools.js';
import { registerExtractBrand } from './tools/extract-brand.js';
import { registerRecordCapture } from './tools/record-capture.js';
import { registerOpenInBuilder } from './tools/open-in-builder.js';
import { setRawFiltersTrusted } from './compose/validation.js';
import { budgetToolCalls } from './compose/request-budget.js';

// Each tool group is registered by a small `registerXxx(server, config)` function, called from
// `createServer`. The surface is authoring-only: samples, schema, validate, edit, compose, inspect and
// probe. Every tool's name and description is
// paid for on every agent turn, so a tool earns its place only when no other one can answer it.

// The tool/prompt surface is fixed for the process lifetime (only `allowNetwork`, start-up
// config, changes it), so the 2026-07-28 `CacheableResult` fields can advertise a real freshness
// window instead of the SDK's conservative `ttlMs: 0`. `private` because the listing depends on this
// server's configuration — no shared intermediary should serve it to another client.
const LIST_CACHE_HINT = { ttlMs: 300_000, cacheScope: 'private' } as const;

// `serverInfo.version` is what every MCP client displays and what the registry listing shows, so it
// has to be the real package version. It was a hardcoded '0.1.0' and had drifted three minor
// releases behind before a pre-release handshake caught it. Read at runtime via createRequire rather
// than imported: tsdown bundles this file into dist/index.js, and a static import would inline the
// version at build time (drifting again the moment the package is bumped) or make the bundler try to
// resolve the manifest as a module. From dist/, '../package.json' is the published manifest.
const packageJson = createRequire(import.meta.url)('../package.json') as { version?: string };
const SERVER_VERSION = packageJson.version ?? 'unknown';

// Config-free tools: the local FFmpeg capability report and the builder hand-off link.
function registerStandaloneTools(server: McpServer, config: McpConfig): void {
  registerGetCapabilities(server, {
    allowRawFilters: config.allowRawFilters,
    allowCapture: config.allowCapture,
    captureHosts: config.captureHosts,
  });
  registerOpenInBuilder(server);
}

// Side-effect-free: builds and configures the server but does NOT connect a transport, so it
// stays unit-testable. The caller (index.ts) hands it to `serveStdio` as a per-connection factory.
export function createServer(config: McpConfig): McpServer {
  // Raw filters: the engine's allow-list unless the operator trusts local templates (fixed for the process).
  setRawFiltersTrusted(Boolean(config.allowRawFilters));
  const server = budgetToolCalls(
    new McpServer(
      { name: 'leclap', version: SERVER_VERSION },
      {
        capabilities: { tools: {}, prompts: {} },
        cacheHints: {
          'tools/list': LIST_CACHE_HINT,
          'prompts/list': LIST_CACHE_HINT,
          'server/discover': LIST_CACHE_HINT,
        },
      }
    )
  );

  registerSamples(server);
  registerGetTemplateSchema(server);
  registerValidateTemplate(server, config);
  registerCompose(server, config);
  registerInspectTools(server, config);

  registerEditTemplate(server);
  registerMediaAnalysis(server, config);
  registerStandaloneTools(server, config);

  // extract_brand fetches websites: register it only when the operator opted into network access.
  if (config.allowNetwork) {
    registerExtractBrand(server, config);
  }

  // record_capture drives a local browser: register it only when the operator opted in (absent from the list otherwise).
  if (config.allowCapture) {
    registerRecordCapture(server, config);
  }

  registerComposeGuide(server);

  return server;
}
