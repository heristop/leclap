# Effects configuration

This reference covers the engine's `effect` section and the host `EffectRenderer` hook that resolves it. Native motion, typography, looks, layers and overlays are documented in [template configuration](./template-configuration.md); encoder, path, concurrency and server settings belong to [engine configuration](./engine-configuration.md).

An `effect` section is a placeholder the engine does not render. It names a versioned effect and its JSON props, and a host that owns a renderer turns it into an ordinary video clip before compilation. The engine ships no renderer, and neither does `@leclap/mcp`: an `effect` section sent to the MCP fails with `effect_backend_unavailable` and a hint pointing to HTML layers.

## Choose a route

| Route               | Configuration                                                                                                                                         | Execution                                          | Best suited to                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Native FFmpeg scene | `caption`, `titleCard`, `lowerThird`, `reveal`, `motion`, `layers`, `look`, `grade`, `graphics` (including `type: "fx"`), `inputs`, `filters`, `maps` | Node, WASM, on-device; filters depend on the build | Portable text, footage, overlays, camera motion, grading and compositing                                |
| HTML layer          | `inputs[].type: "html"` with a `motion` map                                                                                                           | Node, WASM, on-device                              | Per-element choreography: `x`, `y`, `scale`, `scaleX`, `scaleY`, `rotate`, `opacity`, `blur`, `stagger` |
| `effect` section    | `type: "effect"`, exact ID/version, JSON props and named assets                                                                                       | A renderer your host passes to the resolver        | A look you render yourself, with any tool, and feed back as a clip                                      |

Prefer the first two: they render everywhere without a host hook. The six editorial typography samples (`editorial-masked-rise`, `editorial-word-stagger`, `editorial-highlight`, `editorial-blur-rise`, `editorial-split-slide`, `editorial-elastic-stagger`) in [`examples/motion-design/editorial/`](../examples/motion-design/editorial/) are HTML layers with motion tracks. Procedural light and texture (a sheen across a card, a light leak, glints, confetti) is native `graphics[]` with `type: "fx"`, documented in [light and effects](./template-configuration.md#light-and-effects-graphicstype-fx).

## Effect section contract

```json
{
  "global": { "orientation": "landscape", "fps": 30, "musicEnabled": false },
  "sections": [
    {
      "name": "intro",
      "type": "effect",
      "effect": {
        "id": "acme.title-reveal",
        "version": "1.0.0",
        "props": { "headline": "Meet your next favorite", "accent": "mint" },
        "assets": { "logo": "/absolute/path/to/logo.png" }
      },
      "options": { "duration": 4 }
    }
  ]
}
```

| Field                   | Contract                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                  | Required scene identity. Visual section names must be unique after partial expansion; a duplicate fails with `duplicate_visual_section_name`.                 |
| `type`                  | Exactly `effect`.                                                                                                                                             |
| `effect.id`             | Safe identifier: letters, digits, `_`, `.` and `-`, optionally namespaced with `/`. The engine does not know any ID; your renderer decides which it supports. |
| `effect.version`        | Exact semantic version, including valid prerelease and build suffixes. No ranges, tags or `latest`.                                                           |
| `effect.props`          | Required JSON object. JSON values only: no functions or executable code. Their meaning belongs to your renderer.                                              |
| `effect.assets`         | Required object of named asset strings (paths or URLs); `{}` for asset-free effects. Your renderer decides how to read them.                                  |
| `options.duration`      | Positive seconds. The rendered clip must match it within `1e-6` seconds.                                                                                      |
| Native finishing fields | Shared section fields such as transitions, filters, grading, motion and captions stay on the section when it becomes a clip. See the descriptor schema.       |

The reference schema is exported as `EffectReferenceSchema` (and the section as `EffectSectionSchema`), with `EffectReference`, `EffectSection` and `JsonValue` types, from the library entries.

## The `EffectRenderer` hook

`resolveTemplateEffects(template, renderer, { preflight })` validates and expands the template, finds every `effect` section and lowers each one to a `project_video` clip. It is exported from the Node, browser and React Native entries.

```ts
type EffectRenderer = (
  section: EffectSection,
  descriptor: TemplateDescriptor
) => EffectRenderResult | Promise<EffectRenderResult>;

interface EffectRenderResult {
  path: string; // the rendered clip
  metadata: { duration: number; [key: string]: JsonValue }; // seconds; must match options.duration
  provenance?: JsonValue; // opaque; returned unchanged
}
```

How it runs:

1. The template is validated (and partials expanded). A nested unexpanded partial fails with `effect_partial_unresolved`.
2. `preflight(section, descriptor)` runs for every effect, concurrently, before any rendering. Throw from it to reject an unknown ID, a bad prop, a missing asset or an unsupported platform. It receives clones, so it cannot mutate the template.
3. The renderer runs once per effect, sequentially, so it may wrap a single native or WASM engine. It receives clones of the section and descriptor.
4. Each result is checked: a missing or blank `path` fails with `effect_render_invalid_path`, and a `metadata.duration` that differs from `options.duration` by more than `1e-6` seconds fails with `effect_render_duration_mismatch`.
5. Every effect section becomes a `project_video` section of the same name (its `effect` key dropped, its other options kept).

It returns `{ descriptor, userVideoPaths, provenance }`: compile the descriptor and merge `userVideoPaths` (section name to clip path) into your project bindings. `provenance` maps each section name to its render result plus the original `effect` reference, so you can record what produced each clip.

### Example host renderer

This renderer supports one effect, renders it with FFmpeg's `color` source and returns the clip. Replace the body with whatever produces your clip: a headless browser, a canvas, a native engine.

```ts
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { resolveTemplateEffects, type EffectRenderer, type EffectSection } from 'ffmpeg-video-composer';

const run = promisify(execFile);
const SUPPORTED = new Set(['acme.solid-card@1.0.0']);

function preflight(section: EffectSection) {
  const key = `${section.effect.id}@${section.effect.version}`;
  if (!SUPPORTED.has(key)) throw new Error(`unknown effect ${key} in section "${section.name}"`);
  if (typeof section.effect.props.color !== 'string') throw new Error('props.color must be a string');
}

const renderer: EffectRenderer = async (section) => {
  const { duration } = section.options;
  const out = path.resolve('build/effects', `${section.name}.mp4`);
  await mkdir(path.dirname(out), { recursive: true });
  await run('ffmpeg', [
    '-y',
    ...['-f', 'lavfi', '-i', `color=c=${section.effect.props.color}:s=1280x720:r=30:d=${duration}`],
    ...['-pix_fmt', 'yuv420p', out],
  ]);

  return { path: out, metadata: { duration }, provenance: { renderer: 'acme/solid-card' } };
};

const resolved = await resolveTemplateEffects(template, renderer, { preflight });
// Compile resolved.descriptor with resolved.userVideoPaths merged into the project's userVideoPaths.
```

## Failure behaviour

Calling a core compile entry with an unresolved `effect` section fails with `effect_backend_unavailable` before platform initialization, even when `skipValidation` is set. Ordinary templates are unchanged. The MCP validates and composes no `effect` section either; it reports the same code with a hint to use an HTML layer.

On-device and browser callers compile the resolved descriptor like any other, but they do not render effects themselves. Run the resolver where your renderer lives and hand the clip to the app.

## Reproducibility

Pin the renderer's identity and version in `effect.version`, keep the props and assets with the template, and record `provenance`. The resolver does not cache clips; caching is the renderer's concern.
