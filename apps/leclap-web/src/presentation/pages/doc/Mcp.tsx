import { Link } from 'react-router-dom';
import { Seo } from '@/presentation/components/Seo';
import {
  Callout,
  Code,
  DefList,
  DocSection,
  JsonBlock,
  Prose,
  Sample,
  Tip,
} from '@/presentation/components/doc/DocBlocks';
import { mcpDoc } from '@/presentation/components/doc/mcpDocs';
import { Terminal } from '@/presentation/components/doc/terminal';
import { DocPageHeader } from './DocLayout';

// The MCP reference. The tool list, config table and sample configs live in `mcpDocs.ts`, which
// mirrors packages/leclap-mcp/README.md — tool names, config keys and defaults must match the
// server, so change them together.

const toolRows = mcpDoc.tools.map((tool) => ({
  term: tool.name,
  meta: tool.args,
  children: (
    <>
      {tool.optIn ? <strong className="text-accent-700 dark:text-accent-400">Opt-in. </strong> : null}
      {tool.purpose} {tool.when}
    </>
  ),
}));

const configRows = mcpDoc.config.map((entry) => ({
  term: `${entry.flag} · ${entry.env}`,
  meta: `default: ${entry.fallback}`,
  children: entry.detail,
}));

export const DocMcp = () => (
  <>
    <Seo
      title="MCP server — agent-callable video tools"
      description="Configure LeClap MCP for sample discovery, template validation and video rendering: tools, startup flags, environment variables and deadlines."
      path="/doc/mcp"
    />

    <DocPageHeader kicker="The agent path" title="MCP server">
      <Code>@leclap/mcp</Code> exposes the engine as agent-callable tools. The agent is the LLM; the server helps it
      author a descriptor from the schema, then validates and renders it deterministically to an mp4.
    </DocPageHeader>

    <Prose className="mb-10">
      <p>
        For a first project, follow the <Link to="/doc/agents">AI motion graphics walkthrough</Link>. Use the{' '}
        <Link to="/doc/cli">CLI rendering guide</Link> to validate and render the same template from your terminal.
      </p>
    </Prose>

    <DocSection id="what" title="What it is" kicker="Authoring, not generating">
      <Prose>
        <p>
          The server includes <strong>48 packaged showcase samples</strong> with creative direction and input
          requirements. Discovery reads data only; rendering uses your media. Keep the descriptor, assets, fonts,
          configuration and runtime versions together for reproducibility. Different encoders and platforms can produce
          different bytes.
        </p>
        <p>
          It is the second front-end to the engine behind <Link to="/doc/cli">the CLI</Link>, over the same{' '}
          <Link to="/doc/schema">template descriptor</Link>. Anything you can hand-write as a <Code>template.json</Code>{' '}
          an agent can author here, and vice versa.
        </p>
      </Prose>
    </DocSection>

    <DocSection id="tools" title="Tools" kicker={`${mcpDoc.tools.length} tools`}>
      <Prose>
        <p>
          Fifteen tools are always registered, and <Code>--allow-network</Code> adds <Code>extract_brand</Code>. Every
          argument below is the literal key the agent passes. An <Code>effect</Code> section is rejected with{' '}
          <Code>effect_backend_unavailable</Code>: the server ships no effect renderer.
        </p>
        <p>
          The web builder&apos;s <Link to="/doc/webmcp">browser-agent tools</Link> reuse five of these names (
          <Code>validate_template</Code>, <Code>edit_template</Code>, <Code>render_frames</Code>…) with the same meaning
          and the same template revision.
        </p>
      </Prose>
      <DefList rows={toolRows} />
      <Callout label="Typical flow">
        <Code>get_samples</Code> → <Code>get_samples</Code> with an <Code>id</Code> → inspect requirements and customize
        → <Code>validate_template</Code> → <Code>render_frames</Code> to look at the result and check safe zones →
        <Code>edit_template</Code> when something needs fixing → <Code>compose_video</Code> → open the returned{' '}
        <Code>outputPath</Code>.
      </Callout>
    </DocSection>

    <DocSection id="prompt" title="Guided prompt" kicker="`compose-video`">
      <Prose>
        <p>
          The server also ships a prompt, <Code>compose-video</Code>, which surfaces as <Code>/compose-video</Code> in
          clients like Claude Desktop. It takes optional <Code>goal</Code>, <Code>orientation</Code> and{' '}
          <Code>creativeDirection</Code> arguments and primes the agent with the schema, the building-block recipes
          (which filters give which look, the bundled fonts, the on-device filter allowlist) and the validate → compose
          loop.
        </p>
      </Prose>
    </DocSection>

    <DocSection id="agentic-review" title="Agentic PR evidence" kicker="A review-ready recipe">
      <Prose>
        <p>{mcpDoc.agenticReview.intro}</p>
        <ol>
          {mcpDoc.agenticReview.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </Prose>
      <Callout label="Upload boundary">{mcpDoc.agenticReview.uploadBoundary}</Callout>
      <Tip>
        Start from the runnable{' '}
        <a
          href="https://github.com/heristop/leclap/tree/main/examples/agentic-pr-video"
          target="_blank"
          rel="noopener noreferrer"
        >
          agentic PR video example
        </a>
        , then replace its walkthrough and fields with safe evidence from the change under review.
      </Tip>
    </DocSection>

    <DocSection id="run" title="Run it" kicker="stdio">
      <Terminal
        className="max-w-2xl"
        rows={[
          { command: 'npx -y @leclap/mcp', label: 'published — no checkout needed' },
          {
            command: 'node packages/leclap-mcp/dist/index.js',
            label: 'from a checkout, after building the engine and the server',
          },
          {
            command: 'npx @modelcontextprotocol/inspector node packages/leclap-mcp/dist/index.js',
            label: 'poke the tool surface by hand in the MCP Inspector',
          },
        ]}
      />
      <Prose>
        <p>
          The published binary is <Code>leclap-mcp</Code>. It speaks MCP over stdio, where stdout is the protocol
          channel — every diagnostic goes to stderr, including render progress (
          <Code>[compose_video] render &lt;id&gt; NN%</Code>).
        </p>
      </Prose>
    </DocSection>

    <DocSection id="configuration" title="Configuration" kicker="Flags and env">
      <Prose>
        <p>
          Each setting resolves in one order: <strong>CLI flag → environment variable → default</strong>. Directories
          are resolved to absolute paths at start-up. Supplied tilde paths are not expanded; use absolute paths.
        </p>
      </Prose>
      <DefList rows={configRows} />
      <Prose>
        <p>
          These are server settings, separate from template JSON and the library&apos;s <Code>ProjectConfig</Code>.
          <Code>compose_video</Code> binds <Code>fields</Code>, <Code>userVideoPaths</Code> and <Code>locale</Code>; it
          uses the media directory as the asset root and creates one build folder per render. Set orientation and fps in{' '}
          <Code>template.global</Code>. Codec and quality overrides use the library API.
        </p>
        <p>
          One registered-effect preflight or render job runs at a time, with at most eight waiters. Queue wait,
          preflight and worker setup/render have separate deadlines. Preflight probes sequentially and reuses results
          for the same real file within a request. Cancellation kills active probes before releasing the queue slot.
          Cache hits still perform staging and bundling; final FFmpeg assembly also runs.
        </p>
        <p>
          The full{' '}
          <a href="https://github.com/heristop/leclap/blob/main/docs/engine-configuration.md">
            engine configuration reference
          </a>{' '}
          covers output precedence, encoder defaults and platform limits.
        </p>
      </Prose>
      <Callout label="Containment">
        Local input paths — <Code>userVideoPaths</Code>, <Code>probe_media</Code>, <Code>extract_style</Code>,{' '}
        <Code>analyze_music</Code> and <Code>transcribe_media</Code> — must resolve inside the media dir. The check is
        symlink-safe, so a link pointing outside is rejected rather than followed. Remote template URLs are SSRF-guarded
        (http(s) only, private and metadata IPs and redirects blocked), and FFmpeg is invoked through{' '}
        <Code>execFile</Code>, never a shell.
      </Callout>
    </DocSection>

    <DocSection id="claude-desktop" title="Claude Desktop" kicker="`claude_desktop_config.json`">
      <Prose>
        <p>
          Add the server to <Code>~/Library/Application Support/Claude/claude_desktop_config.json</Code> (
          <Code>%APPDATA%\Claude\</Code> on Windows):
        </p>
      </Prose>
      <JsonBlock code={mcpDoc.sampleConfig} />
      <Tip>
        Use absolute paths — env values are not tilde-expanded. From a checkout, swap the command for <Code>node</Code>{' '}
        and point it at <Code>packages/leclap-mcp/dist/index.js</Code>.
      </Tip>
      <Prose>
        <p>
          Then ask for a video in plain language and the agent fetches the schema, authors a descriptor, validates it
          and renders. Or ask it to list samples, retrieve a sample, replace its copy and bind your recording.
        </p>
      </Prose>
    </DocSection>

    <DocSection id="project-scoped" title="Project-scoped wiring" kicker="`.mcp.json`">
      <Prose>
        <p>
          For a per-project server — the shape Claude Code and Cursor read — let the CLI write it:{' '}
          <Code>leclap init my-video --mcp</Code> drops a <Code>.mcp.json</Code> beside the template, with the media dir
          scoped to the project instead of your home directory. The file looks like this:
        </p>
      </Prose>
      <Sample title=".mcp.json written by leclap init --mcp" code={mcpDoc.projectConfig} />
      <Callout label="Absolute paths">
        The generated env paths are absolute and belong to the machine that ran <Code>init</Code>. Move the project and
        you will need to regenerate or edit them.
      </Callout>
    </DocSection>

    <DocSection id="motion" title="Motion beyond filters" kicker="HTML layers">
      <Prose>
        <p>
          For choreography an FFmpeg filtergraph cannot express, author an HTML layer (<Code>inputs[].type</Code>{' '}
          <Code>"html"</Code>) with a <Code>motion</Code> map. Each element can carry <Code>x</Code>, <Code>y</Code>,{' '}
          <Code>scale</Code>, <Code>scaleX</Code>, <Code>scaleY</Code>, <Code>rotate</Code>, <Code>opacity</Code>,{' '}
          <Code>blur</Code> and <Code>stagger</Code> tracks. The layer renders through the same{' '}
          <Code>compose_video</Code> on Node, in the browser and on-device, with nothing to install or opt into.
        </p>
        <p>
          The six editorial samples (<Code>editorial-masked-rise</Code>, <Code>editorial-word-stagger</Code>,{' '}
          <Code>editorial-highlight</Code>, <Code>editorial-blur-rise</Code>, <Code>editorial-split-slide</Code> and{' '}
          <Code>editorial-elastic-stagger</Code>) show the pattern; fetch one with <Code>get_samples</Code>.
        </p>
      </Prose>
      <Callout label="effect sections">
        <Code>type: &quot;effect&quot;</Code> sections are for hosts that bring their own renderer through the library
        API (see <Link to="/doc/effects">effect sections</Link>). The MCP server fails them with{' '}
        <Code>effect_backend_unavailable</Code> and points to HTML layers instead.
      </Callout>
    </DocSection>

    <DocSection id="architecture" title="How a render is isolated" kicker="Forked worker">
      <Prose>
        <p>
          <Code>compose_video</Code> never compiles in the server process. The engine logs to stdout during a render,
          which would corrupt the JSON-RPC stream — so the render runs in a forked child worker and the result comes
          back over the IPC channel, never the child&apos;s stdout. That also buys clean error capture, the render
          timeout, and dependency-injection state isolation between renders.
        </p>
        <p>
          The result is returned as a <Code>resource_link</Code> pointing at the file rather than megabytes of inlined
          base64: the client opens or fetches it from <Code>&lt;output-dir&gt;/&lt;renderId&gt;/</Code>.
        </p>
      </Prose>
    </DocSection>
  </>
);
