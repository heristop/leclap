<div align="center">

<img src=".github/media/clappy.png" alt="Clappy, the LeClap mascot" width="96" height="92" />

**Build one video template. Reuse it across coding agents.** LeClap renders editable JSON templates with FFmpeg on Node, in the browser or on your phone. Give the same template to another MCP client, or swap inputs and render new videos without spending tokens.

[![CI](https://github.com/heristop/leclap/actions/workflows/ci.yml/badge.svg)](https://github.com/heristop/leclap/actions/workflows/ci.yml)
[![npm: ffmpeg-video-composer](https://img.shields.io/npm/v/ffmpeg-video-composer.svg?label=ffmpeg-video-composer)](https://www.npmjs.com/package/ffmpeg-video-composer)
[![npm: @leclap/cli](https://img.shields.io/npm/v/@leclap/cli.svg?label=%40leclap%2Fcli)](https://www.npmjs.com/package/@leclap/cli)
[![npm: @leclap/mcp](https://img.shields.io/npm/v/@leclap/mcp.svg?label=%40leclap%2Fmcp)](https://www.npmjs.com/package/@leclap/mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[Try it](#-try-it-in-30-seconds) · [Why LeClap](#-why-leclap) · [Use cases](#-what-people-build-with-it) · [Examples](#-template-in-video-out) · [Connect an agent](#-connect-an-agent) · [Docs](https://leclap.dev/doc) · [Showcase](https://leclap.dev/showcase)

</div>

## ⏱ Try it in 30 seconds

Node 24.11 or later and [pnpm](https://pnpm.io). FFmpeg is optional: the CLI brings `ffmpeg-static` along and
uses it when there is no `ffmpeg` on your PATH.

```bash
pnpm dlx @leclap/cli init hello
cd hello && pnpm install && pnpm render
```

On a terminal, `init` asks what to create (a video project, evidence videos, a production folder), the project name, whether to wire an agent (MCP), an optional creative direction and whether to install now; answer yes to the install and go straight to `pnpm render`. Scripts, CI and agents are never asked: `leclap init hello --yes` writes the same project and installs nothing unless you add `--install`.

That writes `build/output.mp4`: three seconds of "Hello, LeClap" on a navy card, from the
`template.json` next to it. Edit the JSON, render again. The project also carries a `.mcp.json` that wires
`@leclap/mcp` for your agent client. npm works too: `npx @leclap/cli init hello`, `npm install`, `npm run render`.

If the title is missing, the `ffmpeg` on your PATH was built without `drawtext` (Homebrew's current build is
one). `npx --no leclap diagnose` lists what your FFmpeg can and can't do.

Rather not install anything? [Open the same template in the web builder](https://leclap.dev/studio/builder#t=v1.RZBBi9VAEIT_StNeFMaoKwjGm6ugKB4ET7IsnZlKMuy8njAzSfb5yH-XSZ5rHz-6q6rrwicU4fbCNkGKX_DJJ9jio3LLX7Wk6GYLigrqkqij1ZeRhBJySeIVzpCFFiQ4Kr6EuktCTtIDqSxnsqKL5IZ-ZdA6-gKyUR0014PzBEMDFCnOmRTDnoHyJBZU7aqTOOkCqPcqgcYYXEPfgIlOseakLnn0-_I0pylm9HP4QLJE78jG04TidaAR4oJXZIqJHGxMhxX6Hrbkhn5i8VipjKCMUsLTP1W5UqjzOjS8GR5C7CTU2mLy0CLXwoKoy1YmsOHTnL39rDW647aXkLEZzke5mdvfF1Y5gVvebdhwbYNbtjHEdN-JfRhSnNWx4Thdjy78n9_WPW752Wv3prsRNuzmdE3ydjPc-1CQDqertEuyFjwWNrxImLEr7qC9MOoHXxBCNPQdt0Gm-moftdh_Tv0-fNDs_4Db9-8MP3LLz9eXVeh-ffHqhg2fKxoPNB6o3vQ-1Bwf0Un-gRlNKT1v2912t_0F),
where it renders in the tab through WebAssembly. The template travels in the URL fragment, which browsers
don't send to servers. `leclap studio template.json` prints that link for any template.

## 🧭 Why LeClap

**1. A template engine.** One JSON file, validated against a schema, describes the whole video: sections, effects, music, transitions. One template, many videos: swap the footage and the copy, keep the structure. The [template schema](https://leclap.dev/doc/schema) and the [descriptor reference](https://leclap.dev/doc) list every field.

<div align="center">
  <img src=".github/media/concept.webp" alt="LeClap in one loop: a JSON template is written, compiled into an FFmpeg timeline, rendered, fanned out into landscape, portrait and square videos, then rendered again to the same digests." width="720" />
</div>

**2. Deterministic.** There is no generative model in the render path. The same template, assets, configuration and runtime give the same video, and a manifest lets you prove it:

```bash
leclap render template.json --output out.mp4 --manifest
leclap verify out.mp4.manifest.json --rerender
```

`--manifest` writes `out.mp4.manifest.json` next to the video, with the template, asset, filtergraph and output
digests. `verify --rerender` renders the recorded template again and compares every digest. That holds **per
platform, not across platforms**: Node and the browser encode with libx264, Android with `libopenh264`, iOS with
`h264_videotoolbox`. Same composition, different pixels. Keep the template and its manifest in git and a changed
effect shows up as a failing diff or a golden test.

**3. AI-driven.** Agents author templates through [`@leclap/mcp`](https://leclap.dev/doc/mcp): `get_capabilities`,
`get_template_schema`, `validate_template`, then `compose_video`. Coding agents can share the same JSON template
through MCP or use the CLI. An AI agent uses tokens when it writes or edits a template. LeClap renders the
template locally, including repeat renders and variations with different inputs, with zero tokens per render.

```json
{
  "mcpServers": {
    "leclap": {
      "command": "npx",
      "args": [
        "-y",
        "@leclap/mcp",
        "--media-dir",
        "/absolute/path/to/video-assets",
        "--output-dir",
        "/absolute/path/to/video-renders"
      ]
    }
  }
}
```

It runs on Node, in the browser (WebAssembly) and on-device, with no server in between, and there is a CLI.

## 🧰 What people build with it

Eight jobs the [showcase](https://leclap.dev/showcase) already renders, each with its template. Click a frame to open
the sample.

<sub>USED AT &nbsp;—&nbsp; <b>Carrefour</b></sub>

<table>
  <tr>
    <td width="25%" valign="top">
      <a href="https://leclap.dev/showcase?sample=web-app-promo"><img src="apps/leclap-web/public/videos/showcase/web-app-promo.webp" alt="Product launches and promos: a frame of the web-app-promo sample" width="240" /></a><br />
      <b>Product launches and promos</b><br />
      A screenshot, a headline and a camera tilt. Swap the screenshot, keep the launch.
    </td>
    <td width="25%" valign="top">
      <a href="https://leclap.dev/showcase?sample=formats"><img src="apps/leclap-web/public/videos/showcase/formats.webp" alt="Reels in three formats: a frame of the formats sample" width="240" /></a><br />
      <b>Reels in three formats</b><br />
      One template: a 16:9 film, a 9:16 cut and a square post. Recomposed, not cropped.
    </td>
    <td width="25%" valign="top">
      <a href="https://leclap.dev/showcase?sample=html-card"><img src="apps/leclap-web/public/videos/showcase/html-card.webp" alt="Real-estate listings: a frame of the html-card sample" width="240" /></a><br />
      <b>Real-estate listings</b><br />
      Address, price and rooms are typed fields. One template lists every property.
    </td>
    <td width="25%" valign="top">
      <a href="https://leclap.dev/showcase?sample=html-speaker"><img src="apps/leclap-web/public/videos/showcase/html-speaker.webp" alt="Conference openers and lower thirds: a frame of the html-speaker sample" width="240" /></a><br />
      <b>Conference openers and lower thirds</b><br />
      Date, venue, speaker and talk title, laid out in HTML and CSS, rendered by FFmpeg.
    </td>
  </tr>
  <tr>
    <td width="25%" valign="top">
      <a href="https://leclap.dev/showcase?sample=word-captions"><img src="apps/leclap-web/public/videos/showcase/word-captions.webp" alt="Word-timed captions: a frame of the word-captions sample" width="240" /></a><br />
      <b>Word-timed captions</b><br />
      Speech-to-text timings in; a karaoke highlight or loud capitals out.
    </td>
    <td width="25%" valign="top">
      <a href="https://leclap.dev/showcase/pr-evidence"><img src="apps/leclap-web/public/videos/showcase/pr-evidence.webp" alt="Pull request evidence in CI: a frame of the pr-evidence sample" width="240" /></a><br />
      <b>Pull request evidence in CI</b><br />
      An agent writes the template, LeClap renders the review clip. This repo does it on its own pull requests.
    </td>
    <td width="25%" valign="top">
      <a href="https://leclap.dev/showcase?sample=html-stats"><img src="apps/leclap-web/public/videos/showcase/html-stats.webp" alt="Recaps and stat cards from data: a frame of the html-stats sample" width="240" /></a><br />
      <b>Recaps and stat cards from data</b><br />
      The numbers are typed fields. <code>leclap render --set</code> fills them, one render per row.
    </td>
    <td width="25%" valign="top">
      <a href="https://leclap.dev/showcase?sample=present-yourself"><img src="apps/leclap-web/public/videos/showcase/present-yourself.webp" alt="Shot and rendered on a phone: a frame of the present-yourself sample" width="240" /></a><br />
      <b>Shot and rendered on a phone</b><br />
      Film a clip, add effects and music, render it on the device. Nothing is uploaded.
    </td>
  </tr>
</table>

## 🎥 Demo

https://github.com/user-attachments/assets/eaaf6266-7549-41ba-ae27-bf08becc6637

Watch the LeClap showcase above, or [watch with captions on leclap.dev](https://leclap.dev/#film).

## 🎞 Template in, video out

Three templates from this repo and what they render to. Click a frame to play the render.

| Template                                                                                       | Render                                                                                                                                                                                     | What it shows                                                                                                                                    |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`footage-edit.json`](examples/motion-design/footage-edit.json)<br/>4 KB of JSON               | <a href="https://leclap.dev/videos/showcase/footage-edit.mp4"><img src="apps/leclap-web/public/videos/showcase/footage-edit.webp" alt="Footage edit render" width="260" /></a>             | Five recorded clips, five edits: a portrait clip over its own blur, a keyframed pan under a LUT, a speed ramp, a freeze frame, a B-roll cutaway. |
| [`before-after.json`](examples/agentic-pr-video/before-after.json)<br/>a PR review clip        | <a href="https://leclap.dev/videos/showcase/before-after.mp4"><img src="apps/leclap-web/public/videos/showcase/before-after.webp" alt="Before/after PR evidence render" width="260" /></a> | The video an agent attaches to a pull request: the change named, the old behaviour, a wipe to the new one, what to check.                        |
| [`effects-tour.json`](examples/motion-design/effects-tour.json)<br/>ten chapters, one template | <a href="https://leclap.dev/videos/showcase/effects-tour.mp4"><img src="apps/leclap-web/public/videos/showcase/effects-tour.webp" alt="The effects tour render" width="260" /></a>         | Seven minutes of kinetic type, camera moves, transitions, captions, light effects, looks, footage edits, sound and music.                        |

Every sample and its template is on the [showcase](https://leclap.dev/showcase). Each effect, one frame at a
time, in the [gallery](docs/gallery.md).

For a video, editable JSON and step-by-step rendering instructions, start with
[animated titles](https://leclap.dev/showcase/type-impact),
[HTML motion graphics](https://leclap.dev/showcase/html-motion), or
[AI-agent PR evidence](https://leclap.dev/showcase/pr-evidence).

## 🤖 Connect an agent

- **Structured authoring:** discover samples and motion primitives, then write against the template schema.
- **Precise revisions:** validate, inspect rendered frames, and patch the scenes that need work.
- **Human control:** keep the editable JSON and open it in the visual builder.
- **Local rendering:** use the CLI or MCP server on your computer; the same core also runs in browsers and native apps.

Make product demos, branded social clips or before/after review videos. LeClap composes existing assets; your agent writes the template. Reproducible renders require the same inputs, configuration and runtime. An external AI provider has its own data handling, separate from local rendering.

Start with the [agent guide](docs/ai-agents.md): MCP setup, a first prompt, a CLI alternative and a revision workflow. The same tools are reachable from [browser agents in the builder](docs/webmcp.md) (WebMCP), and the [agent-made PR video](examples/agentic-pr-video) shows the loop end to end.

## 🖥 Platforms and CLI

| Where              | How it renders                                                  | Encoder             |
| ------------------ | --------------------------------------------------------------- | ------------------- |
| Node               | System FFmpeg, falling back to `ffmpeg-static`                  | `libx264`           |
| Browser            | FFmpeg compiled to WebAssembly, in the tab; nothing is uploaded | `libx264`           |
| Android, on-device | An LGPL build of FFmpeg linked into the app                     | `libopenh264`       |
| iOS, on-device     | An LGPL build of FFmpeg linked into the app                     | `h264_videotoolbox` |

The `leclap` command covers `init`, `render`, `validate`, `samples`, `verify`, `snapshot`, `compare`, `timeline`,
`resolve`, `style`, `studio` and `diagnose`; see the [CLI reference](https://leclap.dev/doc/cli). Engine settings,
environment variables and encoder tiers are in the [engine configuration](https://leclap.dev/doc/engine).

## 🆚 How it compares

Four ways to get a video out of JavaScript, and when each one is the right call. Claims about the others come
from their own docs; a "—" means their docs don't say. The [full comparison](docs/comparison.md) has the
sources and the caveats, ours first.

|                         | **LeClap**                                                  | Remotion                                                                                 | editly                                       | fluent-ffmpeg                                         |
| ----------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| What it is              | A JSON template compiled to FFmpeg                          | Videos written as React components                                                       | Declarative editing, as a CLI and a Node API | A chainable Node API over the `ffmpeg` CLI            |
| You write               | JSON, validated against a schema                            | React (TypeScript)                                                                       | A JSON5 spec or CLI flags                    | Chained method calls                                  |
| Node                    | ✅                                                          | ✅ also Lambda and Vercel                                                                | ✅ needs `ffmpeg`, `ffprobe`, headless GL    | ✅ needs `ffmpeg`, `ffprobe`                          |
| Browser                 | ✅ WebAssembly                                              | ✅ WebCodecs, since 4.0.491                                                              | —                                            | —                                                     |
| React Native, on-device | ✅ FFmpeg linked into the app                               | —                                                                                        | —                                            | —                                                     |
| Same input, same output | ✅ per platform¹                                            | ✅ if animations derive from the frame number                                            | —                                            | —                                                     |
| Agent tooling           | ✅ `@leclap/mcp`: schema, validate, render                  | ✅ a system prompt for LLMs writing React                                                | —                                            | —                                                     |
| Licence                 | MIT                                                         | Free for individuals, non-profits and for-profit companies up to 3 employees; paid above | MIT                                          | MIT, archived in May 2025                             |
| Pick it when            | The render happens in an app, or a program writes the video | You think in components, render on servers, or want the ecosystem                        | You want a slideshow from the terminal       | You already use it; its README says it's unmaintained |

<sub>¹ Per platform, not across them: Node and the browser encode with libx264, Android with `libopenh264`, iOS
with `h264_videotoolbox`, and the on-device build drops `boxblur` and rewrites `eq` to `lutyuv`. Same
composition, different pixels.</sub>

Remotion wins more of this than a comparison table usually admits: [LeClap vs Remotion](https://leclap.dev/compare/remotion)
spells out where.

## 📦 Packages

| Package                                                   | One line                                                                                        |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [`ffmpeg-video-composer`](packages/ffmpeg-video-composer) | The engine: `compile()` a JSON template on Node, in the browser or in React Native.             |
| [`@leclap/cli`](packages/leclap-cli)                      | The `leclap` command: `init`, `render`, `validate`, `snapshot`, `verify`, `studio`, `diagnose`. |
| [`@leclap/mcp`](packages/leclap-mcp)                      | The engine as tools an agent can call: read the schema, validate a template, render it.         |

The rest of the monorepo is private: the [creative kit](packages/leclap-creative-kit) (templates, fonts, media),
the [web builder](apps/leclap-web) (React, FFmpeg in WebAssembly), the [Expo app](apps/leclap-expo) (camera to
render, on the phone) and the [Rust engine](packages/ffmpeg-engine) that links FFmpeg into it. Working on the
repo itself: [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## 📚 Read next

- **[Descriptor reference](https://leclap.dev/doc)**: every section, transition, look, caption and filter, one page per topic.
- **[Template configuration](docs/template-configuration.md)** and **[effects](docs/effects-configuration.md)**: the same reference, in the repo.
- **[Engine configuration](docs/engine-configuration.md)**: `ProjectConfig`, environment variables, encoders.
- **[Architecture](docs/architecture.md)** and **[on-device compilation](docs/on-device-compilation.md)**: how one core runs on three FFmpeg builds.
- **[One descriptor, three FFmpeg builds](https://heristop.github.io/blog/2026-08-17-one-descriptor-three-ffmpeg-builds/)**: the long version, on the blog.
- **[Evidence videos from configuration](docs/evidence-video.md)**: a before/after video per pull request from `leclap.config.json` and a content file, with `leclap render evidence`.
- **[Agent-made PR videos](examples/agentic-pr-video)** and **[browser agents in the builder](docs/webmcp.md)**.
- **[Showcase](https://leclap.dev/showcase)**: every template with its render.

## 🤝 Contributing & licence

Issues and PRs welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md). The code is [MIT](LICENSE).

The **LeClap** name and logo are trademarks of Alexandre Mogère. Fork and reuse the code freely, but give your
fork a different name and don't imply endorsement. See [TRADEMARK.md](TRADEMARK.md).
