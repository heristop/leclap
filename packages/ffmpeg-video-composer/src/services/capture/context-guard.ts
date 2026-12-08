// The context-level half of the host guard, for what the proxy cannot see: schemes (`file:`, `chrome:`), a popup
// that loaded something off the allowlist, and service workers (the context blocks them). It shares its refusals with
// the browser's proxy guard, so a run fails with `capture_host_refused` whichever layer caught the page.
import { CaptureError } from './errors';
import { createHostGuard, normalizeHost, type HostGuard } from './host-guard';
import type { ContextLike } from './types';

export interface RunGuard {
  install(context: ContextLike): Promise<void>;
  /** What this run's page reached for outside the allowed hosts, from either layer. */
  refused(): string[];
}

function noop(): void {
  // A close that fails has nothing left to close.
}

function watchPopups(context: ContextLike, guard: HostGuard): void {
  context.on('page', (popup) => {
    popup.waitForLoadState().then(() => {
      if (guard.allowsUrl(popup.url())) return;

      guard.refuse(`popup ${popup.url()}`);
      popup.close().catch(noop);
    }, noop);
  });
}

function sameHosts(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a.map(normalizeHost));
  const right = new Set(b.map(normalizeHost));

  return left.size === right.size && [...left].every((host) => right.has(host));
}

/**
 * The guard of one run. `allowHosts` is only honoured on a browser launched with the same list by
 * `launchCaptureBrowser`: without its proxy a redirect hop to another host is not stopped, and two lists would make
 * the proxy and the errors disagree.
 */
export function createRunGuard(allowHosts: string[], network: HostGuard | undefined): RunGuard {
  if (!network || !sameHosts(allowHosts, network.allowHosts)) {
    throw new CaptureError(
      'capture_host_refused',
      'allowHosts needs a browser from launchCaptureBrowser({ allowHosts }) with the same hosts: its proxy is the network guard'
    );
  }

  const guard = createHostGuard(allowHosts);

  network.reset();

  return {
    install: async (context) => {
      await context.route('**/*', async (route) => {
        const url = route.request().url();

        if (guard.allowsUrl(url)) return route.continue();

        guard.refuse(url);

        return route.abort('blockedbyclient');
      });
      watchPopups(context, guard);
    },
    refused: () => [...new Set([...guard.refused, ...network.refused])],
  };
}
