// Deprecated since @leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor.
export function uploadToGitlab(options: {
  api: string;
  project: string;
  token: string;
  file: string;
  fetch?: typeof globalThis.fetch;
}): Promise<{ url: string; markdown: string }>;
