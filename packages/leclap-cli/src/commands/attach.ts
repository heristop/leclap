import { readFile } from 'node:fs/promises';
import { defineCommand } from 'citty';
import { uploadToGitlab } from '../attach-gitlab.js';
import { fail, step } from '../ui.js';

// `leclap attach github --script` prints the browser script that uploads to a GitHub PR page.
// `leclap attach gitlab <file> [--url] [--api URL] [--project ID]`: uploads the evidence video to a GitLab
// project and prints the Markdown that plays it in a merge request note (or the URL with --url). `--api` and
// `--project` default to CI_API_V4_URL and CI_PROJECT_ID; the token is read from GITLAB_TOKEN only, never a flag.

export interface AttachReport {
  ok: boolean;
  stdout: string;
  stderr: string[];
}

export interface AttachGitlabOptions {
  file: string;
  url?: boolean;
  api?: string;
  project?: string;
}

type Env = Record<string, string | undefined>;

interface GitlabSettings {
  api: string;
  project: string;
  token: string;
}

function gitlabSettings(options: AttachGitlabOptions, env: Env): GitlabSettings | string {
  const api = [options.api, env.CI_API_V4_URL].find(Boolean);
  const project = [options.project, env.CI_PROJECT_ID].find(Boolean);
  const token = env.GITLAB_TOKEN;
  const missing = [
    api ? '' : 'CI_API_V4_URL (or --api)',
    project ? '' : 'CI_PROJECT_ID (or --project)',
    token ? '' : 'GITLAB_TOKEN',
  ].filter(Boolean);

  if (!api || !project || !token) return `missing ${missing.join(', ')}`;

  return { api, project, token };
}

export async function attachGitlabReport(
  options: AttachGitlabOptions,
  env: Env,
  fetch?: typeof globalThis.fetch
): Promise<AttachReport> {
  const settings = gitlabSettings(options, env);

  if (typeof settings === 'string') return { ok: false, stdout: '', stderr: [settings] };

  try {
    const { url, markdown } = await uploadToGitlab({ ...settings, file: options.file, fetch });

    return { ok: true, stdout: `${options.url ? url : markdown}\n`, stderr: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return { ok: false, stdout: '', stderr: [message.split(settings.token).join('***')] };
  }
}

function emit(report: AttachReport): void {
  process.stdout.write(report.stdout);

  if (report.ok) return;

  for (const line of report.stderr) console.error(`${fail('attach failed')} ${step(line)}`);

  process.exitCode = 1;
}

// The script sits in dist/assets next to the bundle (and in assets/ at the package root when run from source).
export async function attachGithubScript(): Promise<string> {
  const candidates = ['./assets/attach-github.js', '../../assets/attach-github.js'];
  const reads = candidates.map((candidate) => readFile(new URL(candidate, import.meta.url), 'utf8').catch(() => null));
  const script = (await Promise.all(reads)).find((text) => text !== null);

  if (script === undefined) throw new Error('attach-github.js is missing from this install');

  return script;
}

const github = defineCommand({
  meta: {
    name: 'github',
    description: 'Print the script that uploads a video as a GitHub attachment, from the PR page in your browser',
  },
  args: {
    script: { type: 'boolean', description: 'Print the script to stdout (GitHub has no upload API)' },
  },
  async run({ args }) {
    if (!args.script) {
      emit({
        ok: false,
        stdout: '',
        stderr: ['GitHub has no upload API: run `leclap attach github --script` and run it in the PR page'],
      });

      return;
    }

    try {
      process.stdout.write(await attachGithubScript());
    } catch (error) {
      emit({ ok: false, stdout: '', stderr: [error instanceof Error ? error.message : String(error)] });
    }
  },
});

const gitlab = defineCommand({
  meta: { name: 'gitlab', description: 'Upload a file to a GitLab project and print the Markdown that embeds it' },
  args: {
    file: { type: 'positional', description: 'The file to upload (an evidence video)', required: true },
    url: { type: 'boolean', description: 'Print the upload URL instead of the Markdown' },
    api: { type: 'string', description: 'GitLab API v4 URL (default: CI_API_V4_URL)' },
    project: { type: 'string', description: 'Project id or path (default: CI_PROJECT_ID)' },
  },
  async run({ args }) {
    emit(
      await attachGitlabReport({ file: args.file, url: args.url, api: args.api, project: args.project }, process.env)
    );
  },
});

export const attach = defineCommand({
  meta: { name: 'attach', description: 'Upload evidence to a code host so a pull request can play it' },
  subCommands: { github, gitlab },
});
