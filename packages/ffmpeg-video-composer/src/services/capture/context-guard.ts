// The context-level half of the host guard, for what the proxy cannot see: schemes (`file:`, `chrome:`), a popup
// that loaded something off the allowlist, and service workers (the context blocks them). It shares its refusals with
// the browser's proxy guard, so a run fails with `capture_host_refused` whichever layer caught the page.
import { createHostGuard, type HostGuard } from './host-guard';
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

export function createRunGuard(allowHosts: string[], network: HostGuard | undefined): RunGuard {
  const guard = createHostGuard(allowHosts);

  network?.reset();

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
    refused: () => [...new Set([...guard.refused, ...(network?.refused ?? [])])],
  };
}
