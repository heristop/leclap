# Plan: an `@leclap/evidence` package

Issue: #263. Plan only; the move happens after 3.4.0. Surveyed on the tip of PR #254 (`feat/evidence-step-focus`, `2722c1e88`).

## Decisions in one place

1. **Generic video primitives stay in the engine.** The walkthrough and comparison layouts, `focus`, `wipe`, `redact`, the cursor (track, path, sprite, skins) and the section `when` gates are generic: any template can use them. `@leclap/evidence` owns only what exists because of the evidence product: the `evidence` config block, its cross-key rules, the packaged evidence templates and partials, capture recipes and the CLI glue.
2. **The extension point already half exists.** `registerScopeBlock` and `registerScopeRule` (`core/scope-registry.ts`) are already how the engine learns the `evidence` block. Today `schemas/project-file.schemas.ts` hard-wires the import. The work is to make those two registrations public and add one more for the project file schema.
3. **Dependency direction:** engine <- evidence <- CLI; MCP depends on the engine only, and reaches evidence through an optional peer.
4. **The budget win is small and honest.** Moving evidence-only code saves about 0 KB of the browser eager load and 0 characters of the web prompt, because the evidence schemas are Node-only. Where it does pay: Node bundle (about 60 KB), the samples registry (about 440 KB of 929 KB) and the published tarball.
5. **Order:** extension API in the engine (3.5.0), then the package, then CLI and MCP switch, then the engine drops the code (4.0.0, a breaking removal of exports).

## 1. What moves and what stays

Rule: if a template with no evidence in sight could use it, it stays. Sizes are bytes on the PR #254 tip.

### Moves to `@leclap/evidence`

| From                                | Files                                                                                                                                                                                                                                                                                                             | Bytes            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| engine `src/schemas/`               | `evidence.schemas.ts`, `evidence-brand`, `-cursor`, `-font`, `-labels`, `-layout`, `-poster`, `-slate`, `-wipe` `.schemas.ts`                                                                                                                                                                                     | about 33 KB      |
| engine `src/schemas/`               | `evidence-rules.ts`, `-mode-rules`, `-column-rules`, `-font-rules`, `-slate-rules` (the `evidenceScopeRule`)                                                                                                                                                                                                      | about 31 KB      |
| engine `tests/`                     | `evidence-config`, `evidence-rules`, `evidence-partials`, `evidence-house-render`, `evidence-phone-render`, `evidence-redact-render`, `evidence-corner-mark-render`, `evidence-first-frame`, `evidence-kinetic-copy-render`, `evidence-shells-unchanged-render`; fixtures `evidence-baseline/`, `evidence-phone/` | n/a              |
| engine `features/`                  | `evidence.feature`, `steps/evidence.steps.ts`, `fixtures/evidence/`                                                                                                                                                                                                                                               | n/a              |
| engine `src/samples/generated.json` | the 3 evidence templates (`evidence`, `evidence-dark`, `evidence-house`), about 306 KB; `pr-evidence` and `before-after` (about 33 KB) are product samples and move with them                                                                                                                                     | 440 KB of 929 KB |
| creative kit                        | `src/templates/evidence/*` (templates, config and content schemas, examples), `src/partials/evidence-*.json`, `scripts/gen-evidence-schemas.ts`, evidence tests and snapshot, evidence part of `partials.generated.ts`                                                                                            | about 520 KB     |
| CLI                                 | `evidence-starter.ts`, `evidence-template.ts`, `commands/evidence-init.ts`, the `render evidence` id resolution, the evidence block handling in `project-file.ts`, the `pr-block.ts` evidence copy, evidence tests                                                                                                | about 20 KB      |
| examples and skills                 | `examples/evidence-ci/*` (capture recipes, `capture-cursor.mjs`, `capture-rects.mjs`, attach scripts, CI templates), `examples/agentic-pr-video/evidence-skill/`, `examples/evidence-walkthrough.content.json`                                                                                                    | about 45 KB      |
| docs                                | `docs/evidence-video.md`, `docs/gallery/evidence/`, the evidence part of `docs/template-configuration.md`                                                                                                                                                                                                         | n/a              |

### Stays in the engine

| Area                 | Files                                                                                                                                                    | Why                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Walkthrough layout   | `schemas/layout-walkthrough.schemas.ts`, `.docs.ts`, `core/layout/walkthrough-*.ts`, `editor/presets/layout-walkthrough*.ts`                             | a layout, usable by any app demo                       |
| Cursor               | `core/cursor/*`, `schemas/layout-cursor.schemas.ts`, `editor/presets/cursor-sprite.ts`, `layout-walkthrough-cursor*.ts`                                  | pointer overlay on a layout; the track is capture data |
| Redact               | `schemas/redact.schemas.ts`, `editor/presets/redact-chain.ts`, `layout-comparison-redact.ts`, `editor/utils/redact-guard.ts`, `director/redact-probe.ts` | a privacy filter on any footage                        |
| Comparison and wipe  | `schemas/layout.schemas.ts` comparison, `comparison-wipe-*`, `wipe-edge.ts`                                                                              | generic before/after                                   |
| Scope machinery      | `core/scopes.ts`, `core/scope-registry.ts`, `services/validation/scope-validation.ts`                                                                    | the host of the extension point                        |
| MCP and CLI generics | `leclap-mcp` tools, CLI `cursor-tracks.ts`, `render-args.ts` cursor handoff                                                                              | read the engine layouts, not the evidence block        |

Judgement calls, flagged for review:

- `cursor-tracks.ts` (CLI) loads `ProjectConfig.cursorTracks` for the generic layout. It stays in the CLI, but it reads the evidence block today (`config.project`); it must read through the scope registry, not a hard-coded key.
- `evidence-mode-rules.ts` exports `CAPTION_FADE`, which `services/poster-node.ts` imports. Move the constant to the engine (`core/captions`), then the file can move.
- The `evidence` sample category (`samples/types.ts`) stays a plain string: the package contributes samples, the engine does not know the name.

## 2. The validation extension point

What exists: `registerScopeBlock(block, schema)` and `registerScopeRule(block, rule)`; `scope-validation.ts` calls them for any declared scope (`global.scopes`, `project: "evidence"`). What does not: `ProjectFileSchema` is `.strict()` and lists `evidence`; `PROJECT_BLOCK_SCHEMAS` is a constant; `content-schema.ts` reads that constant.

Proposal, exported from `ffmpeg-video-composer/node-extras` (Node only, so browser and device bundles stay untouched):

```ts
// One call per block, replacing the three hard-wired spots.
export interface ProjectBlock {
  name: string; // 'evidence'
  schema: z.ZodType; // the block, validated in leclap.config.json and on render overrides
  rule?: ScopeRule; // cross-key findings (error | warn), today's evidenceScopeRule
  docs?: () => void; // attach authoring prose to the JSON schema, like describeSchemaDocs
}

export function registerProjectBlock(block: ProjectBlock): void;
export function projectBlocks(): ReadonlyMap<string, ProjectBlock>;
// ProjectFileSchema becomes a function of the registry:
export function projectFileSchema(): z.ZodObject; // fixed keys + one optional key per registered block
```

Rules of the API:

- Registration is a side effect of importing `@leclap/evidence` (as `project-file.schemas.ts` does today); the CLI imports it once at startup. An unregistered block in `leclap.config.json` fails with a hint naming the package ("install `@leclap/evidence`").
- `registerScopeBlock` and `registerScopeRule` stay as the low-level pair; `registerProjectBlock` calls both.
- `ScopeRule` signature and `ScopeRuleFinding` do not change: the finding shape is what MCP and `leclap validate` already render.
- Compatibility window: engine 3.5.0 keeps its built-in evidence block (registered through the new API); 4.0.0 deletes it. `PROJECT_BLOCK_SCHEMAS` and `ProjectFileSchema` stay as deprecated aliases for one minor.
- Partials: the creative kit's evidence partials are expanded by the existing partial mechanism; no engine hook is needed beyond the scope block they declare.

## 3. Package boundaries and dependencies

```
ffmpeg-video-composer  <-  @leclap/evidence  <-  @leclap/cli
        ^                         .
        +------- @leclap/mcp -----+  (optional peer)
```

- `@leclap/evidence` (new, published): `dependencies: {}`; `peerDependencies: ffmpeg-video-composer ^3.5`; creative kit assets it needs are bundled in (the kit stays private and is a dev dependency). Entry points: `.` (registers the block and rule, exports `EvidenceConfigSchema`, `evidenceConfigJsonSchema`), `./templates` (the template and partial JSON, plus a sample provider), `./capture` (the capture helpers as importable modules, `capture-cursor`, `capture-rects`, typed).
- Engine: no import of evidence. A lint (`dependency-cruiser` already in the repo) forbids `ffmpeg-video-composer` importing `@leclap/evidence`.
- CLI: `dependencies: @leclap/evidence`. `render evidence`, `init --evidence`, `validate` of the block keep working with the same flags. It loads the package eagerly (Node, no budget).
- MCP: depends on the engine only. `get_template_schema` prose about the walkthrough stays (engine layout). The evidence skill and recipe in the README become a dynamic import of `@leclap/evidence` when present (`validate`, `list_samples` then see the block and templates), otherwise absent; no hard dependency, so MCP installs stay small.
- Sample registry: the engine's `generate-samples.ts` stops reading `templates/evidence`; the package ships its own samples list and the CLI merges both when resolving a template id.

## 4. Versioning and release order

Today: engine 3.3.0, CLI 0.7.0, MCP 0.8.0 (3.4.0 is the release before the move).

1. Engine **3.5.0** (minor): `registerProjectBlock`, `projectFileSchema()`, `CAPTION_FADE` relocated; built-in evidence still registered through it. Nothing breaks.
2. **`@leclap/evidence` 0.1.0**, peer `ffmpeg-video-composer ^3.5`. It carries a copy of the code; tests prove byte-identical expansions against the engine's baselines.
3. CLI **0.8.0** and MCP **0.9.0**: depend on the package, drop their own evidence code. Both require engine `^3.5`.
4. Engine **4.0.0** (major, the only breaking step): remove `EvidenceConfigSchema`, `evidenceConfigJsonSchema`, `PROJECT_BLOCK_SCHEMAS` and the evidence samples. The CHANGELOG lists the import to change.
5. Evidence then versions with the engine's minor (peer range `^4`); its own breaking changes get its own major. Release in this order, one publish per merge, each from the main checkout.

## 5. Budget savings

Method: esbuild bundle of `src/browser.ts` and `src/index.ts` and `src/node-extras.ts` from the PR #254 tip (unminified, `packages: external`, metafile `bytesInOutput` per input module). It reproduces the eager walk of `build-output.test.ts` but not tsdown byte for byte (esbuild gave 326 KB for the eager graph, the test reports 341 to 349 KB), so read the ratios, not the absolutes. The prompt figures come from the web's own `promptSchema()` and `compactSchema()` on the engine's JSON schema.

| Budget                                                                                             | Measured                                                                                                                      | Evidence-only share                                                       | Saving from the move                                        |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Browser eager load (cap 360 KB, ratchet 345 KB)                                                    | evidence-named modules in the eager graph: `layout-cursor`, `layout-walkthrough`, `redact` schemas = 5.7 KB of 326 KB (1.7 %) | `evidence*.ts` modules: 0 KB (Node only, not reachable from `browser.ts`) | **about 0 KB.** The 5.7 KB is generic and stays             |
| Node bundle (`index.ts`, 2.77 MB)                                                                  | `evidence-*` files 60 KB (2.2 %); all evidence-named modules 160 KB                                                           | 60 KB                                                                     | about 60 KB                                                 |
| Samples registry (`generated.json`, 929 KB)                                                        | 440 KB are evidence samples (47 %)                                                                                            | 440 KB                                                                    | about 440 KB, loaded by the web Generate dialog and the CLI |
| Web prompt (`DEFAULT_PROMPT_BUDGET` 200 000; schema 260 163 characters with prose, 82 690 without) | walkthrough layout branch 6 042, redact keys 3 459, wipe 3 222, all four with focus 15 638 (6.0 %)                            | 0 evidence-block characters (the block is not in the template schema)     | **0**, because those keys are engine layouts                |

The honest reading: the issue's premise (evidence keys cost the eager load and the prompt) is true of the **generic layouts that evidence drove**, not of the evidence block. Moving the block cannot return that headroom. Three optional levers, independent of the package, if headroom is wanted:

- In `prompt-schema.ts`, add `walkthrough` to the stripped host-only set next to `cursor`: recovers about 6 000 prompt characters (about 1 100 without prose), the same trick `cursor` already uses.
- Lazy-load the walkthrough and cursor layout schemas behind the validator chunk: about 4.8 KB off the eager load, at the cost of a second lazy schema path in `layout.schemas.ts`. Decide with the layout owners; not part of this split.
- Keep the 4 KB headroom rule and lower the ratchet comment noise: a package boundary lets the evidence docs stop appearing in the build-output history comment.

## 6. Migration steps, PR-sized

Each step is one PR and leaves `main` green (`pnpm check`, package tests, `test:integration`).

1. **Engine: extension API.** Add `registerProjectBlock` / `projectFileSchema()`; route `project-file.schemas.ts` and `content-schema.ts` through it; behaviour unchanged. Tests: the existing evidence tests plus one that registers a fake block. Release 3.5.0.
2. **Engine: unknot the couplings.** Move `CAPTION_FADE` out of `evidence-mode-rules.ts`; make the CLI cursor-track loader read the scope registry; add the dependency-cruiser rule (warn only). No file moves yet.
3. **New package, scaffold.** `packages/leclap-evidence`, build with tsdown, tests wired into CI, empty entry. Add to `pnpm-workspace` publish list, docs row in `AGENTS.md` later.
4. **Copy schemas and rules** into the package behind `registerProjectBlock`; engine re-exports them from the package only in step 7. Run both implementations in one test to prove identical findings (golden fixtures from `evidence-baseline/`).
5. **Move templates, partials, generators.** The kit's `templates/evidence` and partials become the package's assets; the samples generator reads two roots; the baseline expansions must stay byte-identical. Regenerate `generated.json`, drop 440 KB from the engine's copy.
6. **Move the capture helpers and skill.** `examples/evidence-ci` and the skill become `./capture` plus examples that import it; `capture-cursor.d.mts` becomes real types. Update `pr-evidence` skill paths and `docs/evidence-video.md`.
7. **CLI and MCP switch.** CLI depends on the package and deletes its copies; MCP gains the optional import. Release package 0.1.0, CLI 0.8.0, MCP 0.9.0.
8. **Engine 4.0.0.** Delete the evidence files, exports and tests; flip the dependency-cruiser rule to error; update the budget comments and ratchets (`build-output.test.ts`); CHANGELOG migration note.

Rollback: steps 1 to 7 are additive; revert one PR at a time. Step 8 is the only one that cannot be reverted without a major.

## 7. Risks and open questions

- **Registration by import side effect** is fragile across duplicate installs (two copies of the engine means two registries). Mitigation: peer dependency, and `registerProjectBlock` throws on a second distinct engine instance. Open: also expose an explicit `loadEvidence()` for hosts that bundle?
- **Where the samples live.** The CLI merging two registries changes `leclap samples list` ordering and web sample picking (`isSeedCandidate`). Open: does the web Generate dialog ever need evidence samples? If not, the 440 KB leaves the web entirely.
- **Creative kit is private**, but the package needs its evidence assets published. Copy at build time, or give the kit a second publishable subpath? Prefer copy plus a drift test.
- **Evidence-driven generic changes will keep coming** (step focus, cursor). They land in the engine and keep costing the eager load. Open: adopt the lazy layout-schema chunk as the real answer to the budget, separately from this plan?
- **Docs split.** `docs/template-configuration.md` documents the evidence block inline; after the move it links out. The schema docs attach through `docs?: () => void`; check `describeSchemaDocs` ordering.
- **Breaking 4.0.0 for one removal** is heavy. Alternative: keep deprecated re-exports in the engine that import the package lazily (peer optional). Cheaper for users, but it re-creates the engine-to-evidence import the lint forbids. Decide at step 8.
- **CI cost.** One more package in the matrix and a real-render evidence suite that must keep running against the engine's built `dist` (the same constraint as today's engine tests).
