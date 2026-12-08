import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface GitlabUploadOptions {
  api: string;
  project: string;
  token: string;
  file: string;
  fetch?: typeof globalThis.fetch;
}

/** POST <api>/projects/<id>/uploads with the file; resolves to the response's { url, markdown }. */
export async function uploadToGitlab({
  api,
  project,
  token,
  file,
  fetch = globalThis.fetch,
}: GitlabUploadOptions): Promise<{ url: string; markdown: string }> {
  const form = new FormData();

  form.append('file', new Blob([await readFile(file)]), path.basename(file));

  const response = await fetch(`${api}/projects/${encodeURIComponent(project)}/uploads`, {
    method: 'POST',
    headers: { 'PRIVATE-TOKEN': token },
    body: form,
  });

  if (!response.ok) throw new Error(`GitLab refused the upload: ${response.status}`);

  const { url, markdown } = (await response.json()) as { url?: unknown; markdown?: unknown };

  if (typeof url !== 'string') throw new Error('GitLab answered without an upload url');

  return { url, markdown: typeof markdown === 'string' ? markdown : url };
}
