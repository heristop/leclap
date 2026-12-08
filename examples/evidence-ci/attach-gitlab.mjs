// Deprecated since @leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor.
// Upload the evidence video to a GitLab project and print the Markdown that plays it in a merge request note.
//
//   node attach-gitlab.mjs out/evidence.mp4         prints ![evidence](/uploads/<hash>/evidence.mp4)
//   node attach-gitlab.mjs --url out/evidence.mp4   prints /uploads/<hash>/evidence.mp4
//
// Reads CI_API_V4_URL and CI_PROJECT_ID (set by GitLab CI) and GITLAB_TOKEN, a project access token with the `api`
// scope: the job token cannot call the uploads endpoint. The token is never printed.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** POST <api>/projects/<id>/uploads with the file; resolves to the response's { url, markdown }. */
export async function uploadToGitlab({ api, project, token, file, fetch = globalThis.fetch }) {
  const form = new FormData();
  form.append('file', new Blob([await readFile(file)]), path.basename(file));

  const response = await fetch(`${api}/projects/${encodeURIComponent(project)}/uploads`, {
    method: 'POST',
    headers: { 'PRIVATE-TOKEN': token },
    body: form,
  });

  if (!response.ok) throw new Error(`GitLab refused the upload: ${response.status}`);

  const { url, markdown } = await response.json();

  return { url, markdown };
}

async function main(argv, env) {
  const wantUrl = argv.includes('--url');
  const file = argv.find((arg) => !arg.startsWith('--'));
  const missing = ['CI_API_V4_URL', 'CI_PROJECT_ID', 'GITLAB_TOKEN'].filter((name) => !env[name]);

  if (!file || missing.length > 0) {
    console.error(
      `usage: node attach-gitlab.mjs [--url] <file>${missing.length > 0 ? ` (missing ${missing.join(', ')})` : ''}`
    );
    process.exit(2);
  }

  const { url, markdown } = await uploadToGitlab({
    api: env.CI_API_V4_URL,
    project: env.CI_PROJECT_ID,
    token: env.GITLAB_TOKEN,
    file,
  });

  console.log(wantUrl ? url : markdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2), process.env).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
