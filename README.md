<div align="center">

<img src=".github/media/clappy.png" alt="Clappy, the LeClap mascot" width="96" height="92" />

# LeClap

**Build one video template. Reuse it across coding agents.** LeClap renders editable JSON templates with FFmpeg on Node, in the browser or on your phone. Give the same template to another MCP client, or swap inputs and render new videos without spending tokens.

[![CI](https://github.com/heristop/leclap/actions/workflows/ci.yml/badge.svg)](https://github.com/heristop/leclap/actions/workflows/ci.yml)
[![npm: ffmpeg-video-composer](https://img.shields.io/npm/v/ffmpeg-video-composer.svg?label=ffmpeg-video-composer)](https://www.npmjs.com/package/ffmpeg-video-composer)
[![npm: @leclap/cli](https://img.shields.io/npm/v/@leclap/cli.svg?label=%40leclap%2Fcli)](https://www.npmjs.com/package/@leclap/cli)
[![npm: @leclap/mcp](https://img.shields.io/npm/v/@leclap/mcp.svg?label=%40leclap%2Fmcp)](https://www.npmjs.com/package/@leclap/mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[Demo](#-demo) · [Template](#-what-a-template-looks-like) · [Try it](#-try-it) · [Use it in code](#-use-it-in-your-code) · [Why LeClap](#-why-leclap) · [Use cases](#-what-people-build-with-it) · [Connect an agent](#-connect-an-agent) · [Compare](#-how-it-compares) · [Docs](https://leclap.dev/doc) · [Showcase](https://leclap.dev/showcase)

</div>

## 🎥 Demo

https://github.com/user-attachments/assets/a95a9dab-c913-49e4-bb41-19c465aa0063

One minute: a template, three places to render it. Also [with captions on leclap.dev](https://leclap.dev/#film).

## 🧩 What a template looks like

One clip, a camera move, and a title you can change per render. This is the whole file:

```json
{
  "global": {
    "orientation": "landscape",
    "musicEnabled": false,
    "fields": { "title": { "type": "text", "default": "Action!" } }
  },
  "sections": [
    {
      "name": "clap",
      "type": "video",
      "options": { "videoUrl": "https://leclap.dev/videos/clapperboard.mp4", "duration": 3 },
      "camera": { "preset": "push-in" },
      "inputs": [
        {
          "name": "headline",
          "type": "html",
          "html": "<div class='title'>{{ title }}</div>",
          "css": ".title { font: 112px Bebas Neue; color: #fff685 }",
          "width": 360,
          "height": 140,
          "options": { "position": "890:530" }
        }
      ]
    }
  ]
}
```

<table>
  <tr>
    <td width="50%" valign="top">
      <img src=".github/media/template-action.webp" alt="The render with its default title: a hand holds a clapperboard, and Action! appears in yellow" width="480" /><br />
      <code>pnpm render</code>
    </td>
    <td width="50%" valign="top">
      <img src=".github/media/template-cut.webp" alt="The same template with another title: Cut! appears in place of Action!" width="480" /><br />
      <code>pnpm render --set title="Cut!"</code>
    </td>
  </tr>
</table>

Transitions, music, captions and effects are more keys in the same file: see the
[template configuration](docs/template-configuration.md), or each effect one frame at a time in the
[gallery](docs/gallery.md).

## ⏱ Try it

Node 24.11 or later and [pnpm](https://pnpm.io). FFmpeg is optional: the CLI brings `ffmpeg-static` along and
uses it when there is no `ffmpeg` on your PATH.

```bash
pnpm dlx @leclap/cli init hello
cd hello && pnpm install && pnpm render
```

That writes `build/output.mp4`: three seconds of "Hello, LeClap" on a navy card, from the `template.json` in the
project. Edit the JSON, or paste the template above over it, and render again. The project also
carries a `.mcp.json` that wires `@leclap/mcp` for your agent client. npm works too: `npx @leclap/cli init hello`, `cd hello`, `npm install`, `npm run render`.

On a terminal, `init` asks a few questions, and the defaults are fine. If you let it install the dependencies, skip
`pnpm install`. Scripts, CI and agents are never asked: `--yes` takes the defaults and installs nothing unless you add
`--install`.

Later, a template with captions or `drawtext` titles needs an FFmpeg built with `drawtext`, and Homebrew's current
build isn't. The render then stops and names what is missing; `pnpm exec leclap diagnose` lists what your FFmpeg can
and can't do.

Rather not install anything? [Open that starter template in the web builder](https://leclap.dev/studio/builder#t=v1.fVRLj-M2DP4rBAe9KVknO7OTVdo5dFugRYseFuih2BksaIl21MiSIcmZBIH_eyE5yew8uj7YJsWPHx8ij9hxIpRHVIEpmR3_YgKrZLxDib-7FLweFIN3DHUgp-HRpA0QBI4pkHGsBSh2iQNrSCbZbAsEmsIWHO0OoMjtKM7h78jwuDGJQXmn2cUMOPQsoGXHwQ8RHLclBog9KYZMl5lIU20ZGuPIwsZbPYc_mHvofI4T6mC4Kcb9EHofuRnsGmjnjQblu56TcS1smLQ1jiP4AJqVDxMVNw2rFOfwmXeGHyFtGCKnZC_5ZM9Zy04b185xFNhaX5PNZfPBsEt0Kpglp6OinlFgN0SjfnU5dI2yIRt5FBin4kaUX47oqGOUWGhQYK4GSlTe-vC1JrVtgx-cRoG-P4GO-KT_lO1Q4lWlF_WSUKAewimS96NA4_ohvSb6qijoJ7ZN6iyK6SPxR212oCzF-NM9ZsN7vHumawJ1nJXvtNk9P4qJ1Pal_daoLYd7BE2JZlPHvlHf_eOHAI0JMcHOaPZv-C1Rv_Jw0t79xtZ6AX_yJ0v9G-gwvAGelOckvnmjQBUjSpzn5OEIvY8mgyQEtuXGrEGb2Fs6SGgs79fwaHTaSFhU1Q9r2LBpN2mSYIR5qdczP1RHb4fEa7DcJAnX1_1-Dcn3598weZiE2qfkuycpaA4SFv0eordGw9VSXVc3t5mq1P-7VNWJp_pO0K_Sy--ZPm8FCcrboXNrIGtaNzOJuyhPK2AN_w4xmeYwU94ldul8kMObWg5HKPdbwtWqoVXTrKHx2fCmqmC57PfweajNNkecEodZ3gTGtRJWpUq8T7MUyMXGh07C0PccFEXOBNO0HqGj0Bo3K5kuCuzM2JTnzLhYVf0efuaaIvzFA7_m_JDBeWnMLhXKRPn2vOBZlvacivqx4M6Qm9K4y9ReEocRBRYEysVyVQmcEChvl9WzkT83FCVWssr7Z7rI-WyqatlEOep0KPOeUFYCdyirUUzS_LrIi_FhFKeFI4_4ZD1flPP3Hy6A28mBQKaYF0X-zPyQZmqojcLxQbyiPDmpXvhY_L-PUZRZfCv--c0LZx8vGYzjw_gw_gc),
where it renders in the tab through WebAssembly. The template travels in the URL fragment, which browsers
don't send to servers. `pnpm exec leclap studio template.json` prints that link for any template.

## 🧱 Use it in your code

The CLI runs on a library you can call yourself: `pnpm add ffmpeg-video-composer`, then

```js
import { compile, loadConfig } from 'ffmpeg-video-composer';

const template = await loadConfig('./template.json');
const project = { buildDir: './build', assetsDir: './assets', fields: { title: 'Cut!' } };

const video = await compile(project, template, { onError: console.error });
```

`video` is the path of the finished file, or `null` if the render failed. It uses the FFmpeg on your PATH. Without one,
allow the `ffmpeg-static` install script (`pnpm approve-builds`), which downloads it. The same `compile()` has
[browser and React Native entry points](packages/ffmpeg-video-composer#entry-points).

## 🧭 Why LeClap

**1. A template engine.** One JSON file, validated against a schema, describes the whole video: sections, effects, music, transitions. One template, many videos: swap the footage and the copy, keep the structure. The [template schema](https://leclap.dev/doc/schema) and the [descriptor reference](https://leclap.dev/doc) list every field.

<div align="center">
  <img src=".github/media/concept.webp" alt="LeClap in one loop: a JSON template is written, compiled into an FFmpeg timeline, rendered, fanned out into landscape, portrait and square videos, then rendered again to the same digests." width="720" />
</div>

**2. Deterministic.** There is no generative model in the render path. The same template, assets, configuration and runtime give the same video, and a manifest lets you prove it:

```bash
pnpm exec leclap render template.json --output out.mp4 --manifest
pnpm exec leclap verify out.mp4.manifest.json --rerender
```

`--manifest` writes `out.mp4.manifest.json` next to the video, with the template, asset, filtergraph and output
digests. `verify --rerender` renders the recorded template again and compares every digest. That holds **per
platform, not across platforms**: Node and the browser encode with libx264, Android with `libopenh264`, iOS with
`h264_videotoolbox`. Same composition, different pixels. Keep the template and its manifest in git and a changed
effect shows up as a failing diff or a golden test.

**3. AI-driven.** Agents author templates through [`@leclap/mcp`](https://leclap.dev/doc/mcp): `get_capabilities`,
`get_template_schema`, `validate_template`, then `compose_video`. Or they use the CLI. Writing or editing a template
costs tokens. Rendering it costs none, however many variations you make.

## 🧰 What people build with it

Eight jobs the [showcase](https://leclap.dev/showcase) already renders, each with its template. Click a frame to open
the sample.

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
      The numbers are typed fields. Loop over your rows: <code>leclap render --set</code> fills them, one render each.
    </td>
    <td width="25%" valign="top">
      <a href="https://leclap.dev/showcase?sample=present-yourself"><img src="apps/leclap-web/public/videos/showcase/present-yourself.webp" alt="Shot and rendered on a phone: a frame of the present-yourself sample" width="240" /></a><br />
      <b>Shot and rendered on a phone</b><br />
      Film a clip, add effects and music, render it on the device. Nothing is uploaded.
    </td>
  </tr>
</table>

To read a template next to its render: [five edits on recorded clips](examples/motion-design/footage-edit.json)
([video](https://leclap.dev/videos/showcase/footage-edit.mp4)), [a pull request clip](examples/agentic-pr-video/before-after.json)
([video](https://leclap.dev/videos/showcase/before-after.mp4)) and [a seven-minute tour of the effects](examples/motion-design/effects-tour.json)
([video](https://leclap.dev/videos/showcase/effects-tour.mp4)).

## 🤖 Connect an agent

Add the MCP server to your client, with a folder it can read media from and one for the renders:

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

Then ask for a video. The agent can:

- **Author against the schema:** discover samples and motion primitives, then write a template that validates.
- **Revise precisely:** look at rendered frames and patch only the scenes that need work.
- **Leave you in control:** the JSON stays editable, by hand or in the visual builder.

The agent writes the template and LeClap composes your existing assets, on your computer. What your agent sends to its
own AI provider is between you and that provider.

The [agent guide](docs/ai-agents.md) has a first prompt, a CLI alternative and a revision workflow. Browser agents get [their own tools in the web builder](docs/webmcp.md) (WebMCP). The [agent-made PR video](examples/agentic-pr-video) shows the loop end to end.

## 🖥 Platforms and CLI

| Where              | How it renders                                                  | Encoder             |
| ------------------ | --------------------------------------------------------------- | ------------------- |
| Node               | System FFmpeg, falling back to `ffmpeg-static`                  | `libx264`           |
| Browser            | FFmpeg compiled to WebAssembly, in the tab; nothing is uploaded | `libx264`           |
| Android, on-device | An LGPL build of FFmpeg linked into the app                     | `libopenh264`       |
| iOS, on-device     | An LGPL build of FFmpeg linked into the app                     | `h264_videotoolbox` |

How one core runs on three FFmpeg builds: the [architecture](docs/architecture.md), the
[on-device build](docs/on-device-compilation.md), and [the long version](https://heristop.github.io/blog/2026-08-17-one-descriptor-three-ffmpeg-builds/) on the blog.

The `leclap` command, by job:

- **Start:** `init`, `samples`, `studio`, `diagnose`
- **Check a template:** `validate`, `resolve`, `timeline`, `snapshot`, `compare`
- **Render and prove it:** `render`, `verify`
- **Read a reference:** `brand`, `style`, `reference`, `beats`, `transcribe`
- **Pull request evidence:** `capture`, `attach`, and `render evidence` for a [before/after video from configuration](docs/evidence-video.md)

The [CLI reference](https://leclap.dev/doc/cli) has every flag. Engine settings, environment variables and encoder
tiers are in the [engine configuration](https://leclap.dev/doc/engine).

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

<sub>¹ Each platform has its own [encoder](#-platforms-and-cli), and the on-device build drops <code>boxblur</code> and
rewrites <code>eq</code> to <code>lutyuv</code>.</sub>

Remotion wins more of this than a comparison table usually admits: [LeClap vs Remotion](https://leclap.dev/compare/remotion)
spells out where.

## 📦 Packages

| Package                                                   | One line                                                                                |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [`ffmpeg-video-composer`](packages/ffmpeg-video-composer) | The engine: `compile()` a JSON template on Node, in the browser or in React Native.     |
| [`@leclap/cli`](packages/leclap-cli)                      | The `leclap` command: create, check, render and verify templates from a terminal.       |
| [`@leclap/mcp`](packages/leclap-mcp)                      | The engine as tools an agent can call: read the schema, validate a template, render it. |

The rest of the monorepo is private: the [creative kit](packages/leclap-creative-kit) (templates, fonts, media),
the [web builder](apps/leclap-web) (React, FFmpeg in WebAssembly), the [Expo app](apps/leclap-expo) (camera to
render, on the phone) and the [Rust engine](packages/ffmpeg-engine) that links FFmpeg into it. Working on the
repo itself: [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## 🤝 Contributing & licence

Issues and PRs welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md). The code is [MIT](LICENSE).

The **LeClap** name and logo are trademarks of Alexandre Mogère. Fork and reuse the code freely, but give your
fork a different name and don't imply endorsement. See [TRADEMARK.md](TRADEMARK.md).
