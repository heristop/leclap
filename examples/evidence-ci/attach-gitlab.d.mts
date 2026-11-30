export function uploadToGitlab(options: {
  api: string;
  project: string;
  token: string;
  file: string;
  fetch?: typeof globalThis.fetch;
}): Promise<{ url: string; markdown: string }>;
