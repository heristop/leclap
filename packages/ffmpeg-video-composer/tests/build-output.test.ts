import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { readFile, stat, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');

function isTsSource(s: string): boolean {
  return s.endsWith('.ts');
}

function instantiateFilesystemNodeAdapter(FilesystemNodeAdapter: new () => unknown): void {
  new FilesystemNodeAdapter();
}

function instantiatePinoLogAdapter(PinoLogAdapter: new () => unknown): void {
  new PinoLogAdapter();
}

function instantiateTemplate(Template: new () => unknown): void {
  new Template();
}

function instantiateProject(Project: new () => unknown): void {
  new Project();
}

// browser.js and every chunk it imports statically, with their code.
async function browserEagerFiles(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const walk = async (file: string): Promise<void> => {
    if (files.has(file)) return;

    const code = await readFile(path.join(DIST_DIR, file), 'utf-8');

    files.set(file, code);
    const imports = [...code.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*["']\.\/([^"']+)["']/g)];

    await Promise.all(imports.map((match) => walk(match[1])));
  };

  await walk('browser.js');

  return files;
}

// A chunk and every chunk it imports, statically or on demand, with their code.
async function chunkGraph(start: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const walk = async (file: string): Promise<void> => {
    if (files.has(file)) return;

    const code = await readFile(path.join(DIST_DIR, file), 'utf-8');

    files.set(file, code);
    const imports = [...code.matchAll(/(?:from\s*|import\()["']\.\/([^"']+)["']/g)];

    await Promise.all(imports.map((match) => walk(match[1])));
  };

  await walk(start);

  return files;
}

describe('Build Output', () => {
  describe('File Existence', () => {
    it('should have index.js in dist', async () => {
      await expect(access(path.join(DIST_DIR, 'index.js'), constants.F_OK)).resolves.toBeUndefined();
    });

    it('should have browser.js in dist', async () => {
      await expect(access(path.join(DIST_DIR, 'browser.js'), constants.F_OK)).resolves.toBeUndefined();
    });

    it('should have index.js.map sourcemap', async () => {
      await expect(access(path.join(DIST_DIR, 'index.js.map'), constants.F_OK)).resolves.toBeUndefined();
    });

    it('should have browser.js.map sourcemap', async () => {
      await expect(access(path.join(DIST_DIR, 'browser.js.map'), constants.F_OK)).resolves.toBeUndefined();
    });
  });

  describe('Valid JavaScript', () => {
    it('index.js should be valid and non-empty JavaScript', async () => {
      const content = await readFile(path.join(DIST_DIR, 'index.js'), 'utf-8');
      expect(content).toBeTruthy();
      expect(content.length).toBeGreaterThan(1000);
      // Should start with valid module syntax
      expect(content).toMatch(/^(import |export |\/\/|\/\*)/);
    });

    it('browser.js should be valid and non-empty JavaScript', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      expect(content).toBeTruthy();
      expect(content.length).toBeGreaterThan(1000);
      expect(content).toMatch(/^(import |export |\/\/|\/\*)/);
    });
  });

  describe('Node.js Build Exports', () => {
    it('should export compile function', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));
      expect(mod.compile).toBeTypeOf('function');
    });

    it('should export loadConfig function', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));
      expect(mod.loadConfig).toBeTypeOf('function');
    });

    it('should export TemplateDirector class', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));
      expect(mod.TemplateDirector).toBeDefined();
      expect(mod.TemplateDirector).toBeTypeOf('function');
    });

    it('should export VideoEditor class', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));
      expect(mod.VideoEditor).toBeDefined();
    });

    it('should export container (tsyringe)', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));
      expect(mod.container).toBeDefined();
      expect(mod.container).toBeTypeOf('object');
    });

    it('should export Node-specific adapters', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));
      expect(mod.FFmpegNodeAdapter).toBeDefined();
      expect(mod.FilesystemNodeAdapter).toBeDefined();
      expect(mod.PinoLogAdapter).toBeDefined();
    });

    it('should export AbstractFFmpeg', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));
      expect(mod.AbstractFFmpeg).toBeDefined();
    });

    it('should export AbstractFilesystem', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));
      expect(mod.AbstractFilesystem).toBeDefined();
    });

    it('should export AbstractLogger', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));
      expect(mod.AbstractLogger).toBeDefined();
    });
  });

  describe('Browser Build Exports', () => {
    it('should export compile function (from compileBrowser)', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      expect(mod.compile).toBeTypeOf('function');
    });

    it('should export FFmpegWasmAdapter', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      expect(mod.FFmpegWasmAdapter).toBeDefined();
      expect(mod.FFmpegWasmAdapter).toBeTypeOf('function');
    });

    it('should export BrowserFilesystemAdapter', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      expect(mod.BrowserFilesystemAdapter).toBeDefined();
    });

    it('should export AbstractFFmpeg', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      expect(mod.AbstractFFmpeg).toBeDefined();
    });

    it('should export AbstractFilesystem', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      expect(mod.AbstractFilesystem).toBeDefined();
    });

    it('should export AbstractLogger', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      expect(mod.AbstractLogger).toBeDefined();
    });

    it('should export Template model', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      expect(mod.Template).toBeDefined();
    });

    it('should export Project model', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      expect(mod.Project).toBeDefined();
    });

    it('should export container (tsyringe)', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      expect(mod.container).toBeDefined();
      expect(mod.container).toBeTypeOf('object');
    });
  });

  describe('Browser Build - Platform Isolation', () => {
    it('should NOT contain node:fs imports', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      expect(content).not.toMatch(/from\s+["']node:fs["']/);
      expect(content).not.toMatch(/import\s*\(\s*["']node:fs["']\s*\)/);
    });

    it('should NOT contain node:events imports', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      expect(content).not.toMatch(/from\s+["']node:events["']/);
      expect(content).not.toMatch(/import\s*\(\s*["']node:events["']\s*\)/);
    });

    it('should NOT contain node:child_process imports', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      expect(content).not.toMatch(/from\s+["']node:child_process["']/);
      expect(content).not.toMatch(/from\s+["']child_process["']/);
    });

    it('should NOT contain node:path imports', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      expect(content).not.toMatch(/from\s+["']node:path["']/);
      expect(content).not.toMatch(/from\s+["']path["']/);
    });

    it('should NOT contain FFmpegNodeAdapter', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      expect(content).not.toMatch(/FFmpegNodeAdapter/);
    });

    it('should NOT contain FilesystemNodeAdapter', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      expect(content).not.toMatch(/FilesystemNodeAdapter/);
    });

    it('should NOT contain PinoLogAdapter', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      expect(content).not.toMatch(/PinoLogAdapter/);
    });
  });

  // The React-Native entry runs in Hermes and drives the native FFmpeg CLI engine. It must never
  // pull in the WASM adapter: `@ffmpeg/ffmpeg`'s worker uses `import(coreURL)` which Metro can't
  // transform, so a single leaked reference breaks the whole Android/iOS bundle. The leak happens
  // when shared code (e.g. TemplateConcreteBuilder) statically imports FFmpegWasmAdapter just to do
  // an `instanceof` check — branch on the virtual-filesystem capability instead.
  describe('React Native Build - Platform Isolation', () => {
    it('should have reactnative.js in dist', async () => {
      await expect(access(path.join(DIST_DIR, 'reactnative.js'), constants.F_OK)).resolves.toBeUndefined();
    });

    it('should NOT contain @ffmpeg/ffmpeg imports', async () => {
      const content = await readFile(path.join(DIST_DIR, 'reactnative.js'), 'utf-8');
      expect(content).not.toMatch(/@ffmpeg\/ffmpeg/);
      expect(content).not.toMatch(/@ffmpeg\/util/);
    });

    it('should NOT bundle the WASM adapter implementation', async () => {
      // `initializeFFmpeg` is the WASM adapter's constructor-time loader — unique to its runtime
      // code (present in browser.js). A doc comment may still mention "FFmpegWasmAdapter" by name,
      // so assert on this implementation token rather than the class name to avoid false positives.
      const content = await readFile(path.join(DIST_DIR, 'reactnative.js'), 'utf-8');
      expect(content).not.toMatch(/initializeFFmpeg/);
    });
  });

  describe('Capture stays out of the browser and React Native builds', () => {
    it.each(['browser.js', 'reactnative.js'])('%s reaches no Playwright code', async (entry) => {
      for (const [file, code] of await chunkGraph(entry)) {
        expect(code, file).not.toMatch(/playwright|capture_playwright_missing/);
      }
    });

    it('the Node entry exports the capture helpers', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));

      expect(mod.recordCursor).toBeTypeOf('function');
      expect(mod.captureRect).toBeTypeOf('function');
      expect(mod.cursorTrack).toBeTypeOf('function');
      expect(mod.pageCursorAt).toBeTypeOf('function');
      expect(mod.recordEvidence).toBeTypeOf('function');
      expect(mod.launchCaptureBrowser).toBeTypeOf('function');
    });
  });

  describe('Sourcemaps', () => {
    it('index.js.map should be valid JSON', async () => {
      const content = await readFile(path.join(DIST_DIR, 'index.js.map'), 'utf-8');
      const sourcemap = JSON.parse(content);
      expect(sourcemap).toBeDefined();
      expect(sourcemap.version).toBe(3);
    });

    it('index.js.map should contain sources array', async () => {
      const content = await readFile(path.join(DIST_DIR, 'index.js.map'), 'utf-8');
      const sourcemap = JSON.parse(content);
      expect(sourcemap.sources).toBeInstanceOf(Array);
      expect(sourcemap.sources.length).toBeGreaterThan(0);
    });

    it('index.js.map should reference TypeScript sources', async () => {
      const content = await readFile(path.join(DIST_DIR, 'index.js.map'), 'utf-8');
      const sourcemap = JSON.parse(content);
      const hasTsSources = sourcemap.sources.some(isTsSource);
      expect(hasTsSources).toBe(true);
    });

    it('browser.js.map should be valid JSON', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js.map'), 'utf-8');
      const sourcemap = JSON.parse(content);
      expect(sourcemap).toBeDefined();
      expect(sourcemap.version).toBe(3);
    });

    it('browser.js.map should contain sources array', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js.map'), 'utf-8');
      const sourcemap = JSON.parse(content);
      expect(sourcemap.sources).toBeInstanceOf(Array);
      expect(sourcemap.sources.length).toBeGreaterThan(0);
    });

    it('browser.js.map should reference TypeScript sources', async () => {
      const content = await readFile(path.join(DIST_DIR, 'browser.js.map'), 'utf-8');
      const sourcemap = JSON.parse(content);
      const hasTsSources = sourcemap.sources.some(isTsSource);
      expect(hasTsSources).toBe(true);
    });
  });

  describe('File Size Constraints', () => {
    it('index.js should be under 1MB', async () => {
      const stats = await stat(path.join(DIST_DIR, 'index.js'));
      const sizeInMB = stats.size / (1024 * 1024);
      expect(stats.size).toBeLessThan(1024 * 1024);
      console.log(`  index.js size: ${sizeInMB.toFixed(2)} MB`);
    });

    it('browser.js should be under 500KB', async () => {
      const stats = await stat(path.join(DIST_DIR, 'browser.js'));
      const sizeInKB = stats.size / 1024;
      expect(stats.size).toBeLessThan(500 * 1024);
      console.log(`  browser.js size: ${sizeInKB.toFixed(2)} KB`);
    });

    // The size a page actually loads before its first compile: browser.js plus every chunk it imports
    // statically (lazy `import()` chunks are fetched later). What stays eager is what the entry's exports need
    // at import time: the zod schemas (the EffectSectionSchema export), the models, the WASM and filesystem
    // adapter classes, tsyringe and reflect-metadata, the theme and platform catalogs, template font specs.
    // The template validator is lazy: its rules lower every overlay sugar (text, lower thirds, kinetic,
    // subtitles, graphics) to find where text lands, so each new graphic or effect grew the eager load with it.
    // It loads with loadTemplateValidation(), resolveTemplateEffects() or the first compile.
    // 340 -> 360 KB: seven named formats and `global.aspect` (core/aspect, the pixel map and the rebasing of
    // format branches, the schema descriptions of each) are eager, since the formats resolver and the platform
    // catalog sit behind the entry's exports.
    it('browser entry eager load (browser.js + static chunks) should be under 360KB', async () => {
      const files = await browserEagerFiles();
      const sizes = await Promise.all(
        [...files.keys()].map(async (file) => (await stat(path.join(DIST_DIR, file))).size)
      );
      const total = sizes.reduce((a, b) => a + b, 0);

      expect(total).toBeLessThan(360 * 1024);
      console.log(`  browser eager load: ${(total / 1024).toFixed(2)} KB across ${files.size} files`);
    });

    // The validator and the overlay lowering it runs (draw layers, the motion timeline) are fetched on demand,
    // in their own chunk, and so is the compile pipeline (director, editor, managers).
    it('browser entry eager load carries neither the template validator nor the render pipeline', async () => {
      const code = [...(await browserEagerFiles()).values()].join('\n');

      expect(code).not.toMatch(/\bBaseTemplateValidator = class\b/);
      expect(code).not.toMatch(
        /function (sectionDrawLayers|motionTimeline|graphicsToFilters|kineticBlocksToFilters)\(/
      );
      expect(code).not.toMatch(/\b(TemplateDirector|VideoEditor|SegmentBuilder) = class\b/);
    });

    it('browser entry loads the template validator on demand', async () => {
      const entry = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      const chunk = /import\(["']\.\/(register-template-validator-[^"']+\.js)["']\)/.exec(entry)?.[1];

      expect(chunk).toBeDefined();
      expect((await browserEagerFiles()).has(chunk as string)).toBe(false);

      const code = [...(await chunkGraph(chunk as string)).values()].join('\n');

      expect(code).toMatch(/\bBaseTemplateValidator = class\b/);
    });

    // The poster (its plan, the footer rasteriser, the FFmpeg arguments) loads with renderPosterBrowser, never up front.
    it('poster chunk is loaded on demand', async () => {
      const entry = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      const chunk = /import\(["']\.\/(poster-browser-[^"']+\.js)["']\)/.exec(entry)?.[1];

      expect(chunk).toBeDefined();
      expect((await browserEagerFiles()).has(chunk as string)).toBe(false);

      const eager = [...(await browserEagerFiles()).values()].join('\n');
      const lazy = [...(await chunkGraph('browser.js')).values()].join('\n');

      expect(eager).not.toContain('PosterError = class');
      expect(lazy).toContain('PosterError = class');
      expect(lazy).toContain('-quality');
    });

    // Validation needs the schemas, not their authoring prose: the fx rows' descriptions and intent
    // (schemas/fx-docs.ts) and the JSON schema built from them (template.schemas.ts) load only where read.
    it('browser entry eager load carries neither the fx prose nor the JSON schema build', async () => {
      const code = [...(await browserEagerFiles()).values()].join('\n');

      expect(code).not.toContain('toJSONSchema(');
      expect(code).not.toContain('Light profile across the band');
    });

    // The same for the authoring prose of the comparison layout and the other described modules
    // (schemas/schema-docs.ts): attached by describeSchemaDocs() where the JSON schema is built.
    it('browser entry eager load carries no comparison or authoring prose', async () => {
      const code = [...(await browserEagerFiles()).values()].join('\n');

      expect(code).not.toContain('in capture pixels');
    });

    // And of the animated graphics (schemas/graphics.docs.ts): the union validates without its prose.
    it('browser entry eager load carries no graphics prose', async () => {
      const code = [...(await browserEagerFiles()).values()].join('\n');

      expect(code).not.toContain('A digital glitch hit');
      expect(code).not.toContain('Animated graphics: flash, bars');
    });

    // Headroom under the 360 KB cap above. The resolution and aspect-ratio work (core/resolution.ts, core/aspect.ts)
    // brought the eager load to about 335 KB; conditional sections and element gates (`$when`), the evidence
    // walkthrough and the redact options then took it to 336.2 KB (344 303 bytes); the comparison wipe's options
    // (2026-12-04: `layout.wipe` schema and docs) to 336.8 KB. 341 KB kept 4 KB.
    // 2026-12-05: the walkthrough layout and its highlight, spotlight and zoom focus styles brought it to 338.5 KB
    // (346 590 bytes); 343 KB keeps 4 KB.
    // 2026-12-05: the walkthrough cursor (its layout and evidence schemas, the track schema, skins and loop) on top
    // brought it to 341.0 KB (349 206 bytes); 345 KB keeps 4 KB.
    // 2026-12-05 (#259): the comparison pane cursor schema and `motionBlur` brought it to 341.3 KB (349 480 bytes);
    // 346 KB keeps 4 KB.
    // 2026-12-05 (#260): the cursor image skin schema brought it to 341.6 KB, its review fixes (the field `off` key,
    // the pinned image input) to 341.75 KB; 346 KB still keeps 4 KB.
    // 2026-12-05 (#261): the cursor synthesizer and the walkthrough `synthesize` key brought it to 342.1 KB (350 289
    // bytes); 346 KB keeps 4 KB.
    // 2026-12-05 (#262): the cursor click sound key and `evidence.music` brought it to 342.2 KB (350 422 bytes); 346 KB
    // keeps 3.8 KB. After merging the synthesized cursor's review fixes it measures 342.45 KB (350 681 bytes); 347 KB
    // keeps 4 KB.
    // 2026-12-16: the walkthrough spotlight looks (the look keys, their prose, the look timeline and its lowering,
    // which validation runs) brought it to 347.0 KB (355 340 bytes); 351 KB keeps 4 KB.
    it('browser entry eager load leaves room for new keys', async () => {
      const total = [...(await browserEagerFiles()).values()].reduce((sum, file) => sum + Buffer.byteLength(file), 0);

      expect(total).toBeLessThan(351 * 1024);
    });

    // The spoken hesitations need a transcript, which the browser has no way to make: the schemas name the languages
    // (core/footage/filler-languages.ts), and their sounds, prompts and planner load with the first take that asks.
    it('browser entry eager load carries no hesitation lexicon nor planner', async () => {
      const code = [...(await browserEagerFiles()).values()].join('\n');

      expect(code).not.toContain('I was thinking, hmm');
      expect(code).not.toMatch(/function (planFillerCuts|splitFillers|framePitch)\(/);
    });

    // HTML layers render with Satori + resvg (WebAssembly, megabytes): never part of the eager load.
    it('browser entry eager load carries no HTML layer rasteriser', async () => {
      const code = [...(await browserEagerFiles()).values()].join('\n');

      expect(code).not.toMatch(/["']satori["']|@resvg\/resvg-wasm|harfbuzzjs/);
    });

    // Animated cards are planned and joined at compile time: that code rides the compile chunk only.
    it('browser entry eager load carries no animated-card planner or assembler', async () => {
      const code = [...(await browserEagerFiles()).values()].join('\n');

      expect(code).not.toMatch(/["']fdAT["']/);
      expect(code).not.toMatch(/function planMotionFrames\(/);
    });

    // Satori is bundled into the lazy chunks (its `harfbuzzjs` import resolved to the shim that waits for the
    // host's bytes); resvg stays a dependency the host's bundler resolves.
    it('browser entry loads the HTML layer rasteriser on demand, Satori with its HarfBuzz shim from there', async () => {
      const entry = await readFile(path.join(DIST_DIR, 'browser.js'), 'utf-8');
      const chunk = /import\(["']\.\/(html-rasteriser-browser-[^"']+\.js)["']\)/.exec(entry)?.[1];

      expect(chunk).toBeDefined();
      expect((await browserEagerFiles()).has(chunk as string)).toBe(false);

      const code = [...(await chunkGraph(chunk as string)).values()].join('\n');

      expect(code).toContain('satori_bct-');
      expect(code).toMatch(/import\(["']@resvg\/resvg-wasm["']\)/);
      expect(code).toMatch(/from ["']harfbuzzjs\/hb\.js["']/);
      expect(code).not.toMatch(/from ["']harfbuzzjs["']|import\(["']harfbuzzjs["']\)/);
    });

    it('sourcemaps should exist and be reasonable size', async () => {
      const indexMapStats = await stat(path.join(DIST_DIR, 'index.js.map'));
      const browserMapStats = await stat(path.join(DIST_DIR, 'browser.js.map'));

      // Sourcemaps should be larger than their source files (they include sourcesContent)
      const indexStats = await stat(path.join(DIST_DIR, 'index.js'));
      const browserStats = await stat(path.join(DIST_DIR, 'browser.js'));

      expect(indexMapStats.size).toBeGreaterThan(0);
      expect(browserMapStats.size).toBeGreaterThan(0);

      // Sourcemaps typically 1-2x the size of the output
      expect(indexMapStats.size).toBeLessThan(indexStats.size * 3);
      expect(browserMapStats.size).toBeLessThan(browserStats.size * 3);
    });
  });

  describe('Build Output Integration', () => {
    it('should import and use exports from dist/index.js', async () => {
      const mod = await import(path.join(DIST_DIR, 'index.js'));

      // Test core exports exist and are the right types
      expect(mod.compile).toBeTypeOf('function');
      expect(mod.loadConfig).toBeTypeOf('function');
      expect(mod.TemplateDirector).toBeDefined();
      expect(mod.VideoEditor).toBeDefined();
      expect(mod.container).toBeDefined();

      // Test that adapters can be instantiated
      const { FilesystemNodeAdapter, PinoLogAdapter, FFmpegNodeAdapter } = mod;

      instantiateFilesystemNodeAdapter(FilesystemNodeAdapter);

      instantiatePinoLogAdapter(PinoLogAdapter);

      // FFmpegNodeAdapter requires constructor params, just verify it's a function
      expect(typeof FFmpegNodeAdapter).toBe('function');

      // Test loadConfig can read a template file
      const templatePath = path.join(__dirname, 'fixtures/picture.json');
      const templateDescriptor = await mod.loadConfig(templatePath);
      expect(templateDescriptor).toBeDefined();
      expect(templateDescriptor.global).toBeDefined();
      expect(templateDescriptor.sections).toBeInstanceOf(Array);
    });

    it('dist/browser.js validates a template once loadTemplateValidation() resolves', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));
      const json = await readFile(path.join(__dirname, 'fixtures/picture.json'), 'utf-8');

      await mod.loadTemplateValidation();

      expect(new mod.Template().loadFromJSON(json).success).toBe(true);
    });

    // Node's `global` becomes `globalThis` in the browser build, but only the free identifier: a local, a parameter
    // or an object key named `global` (the descriptor's own `global`) keeps its name.
    it('dist/browser.js keeps bindings and keys named global', async () => {
      const code = [...(await chunkGraph('browser.js')).values()].join('\n');

      expect(code).toMatch(/global: resolveGlobal\(global, theme\)/);
      expect(code).not.toMatch(/globalThis: |resolveGlobal\(globalThis/);
    });

    it('should import and use exports from dist/browser.js', async () => {
      const mod = await import(path.join(DIST_DIR, 'browser.js'));

      // Test browser-specific exports
      expect(mod.compile).toBeTypeOf('function');
      expect(mod.FFmpegWasmAdapter).toBeDefined();
      expect(mod.BrowserFilesystemAdapter).toBeDefined();
      expect(mod.Template).toBeDefined();
      expect(mod.Project).toBeDefined();
      expect(mod.container).toBeDefined();

      // Test that browser classes can be instantiated
      const { Template, Project } = mod;

      instantiateTemplate(Template);

      instantiateProject(Project);

      // BrowserFilesystemAdapter and FFmpegWasmAdapter need browser environment,
      // just verify they're exported as functions
      expect(typeof mod.BrowserFilesystemAdapter).toBe('function');
      expect(typeof mod.FFmpegWasmAdapter).toBe('function');
    });
  });
});
