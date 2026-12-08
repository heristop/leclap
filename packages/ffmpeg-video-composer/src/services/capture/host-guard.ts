// Which hosts a capture may reach. The check is per host: every port of an allowed host is reachable. The guard also
// keeps what was refused, so a run that tried to leave the allowed hosts fails with `capture_host_refused` even when
// the page swallowed the network error.
const OPEN_SCHEMES = new Set(['http:', 'https:']);
// Documents the page builds itself: nothing leaves the browser.
const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);

export interface HostGuard {
  readonly allowHosts: readonly string[];
  readonly refused: string[];
  allowsHost(hostname: string): boolean;
  /** Whether a request URL may go out: http(s) on an allowed host, or a document the page built itself. */
  allowsUrl(url: string): boolean;
  refuse(what: string): void;
  reset(): void;
}

export function normalizeHost(host: string): string {
  return host.trim().toLowerCase();
}

/** The hostname of a `host:port` authority, with an IPv6 literal kept in brackets (as URL.hostname writes it). */
export function hostnameOf(authority: string): string {
  try {
    return new URL(`http://${authority}`).hostname;
  } catch {
    return '';
  }
}

export function createHostGuard(allowHosts: readonly string[]): HostGuard {
  const allowed = new Set(allowHosts.map(normalizeHost));
  const refused: string[] = [];

  function allowsHost(hostname: string): boolean {
    return allowed.has(normalizeHost(hostname));
  }

  function allowsUrl(url: string): boolean {
    try {
      const parsed = new URL(url);

      if (LOCAL_SCHEMES.has(parsed.protocol)) return true;

      return OPEN_SCHEMES.has(parsed.protocol) && allowsHost(parsed.hostname);
    } catch {
      return false;
    }
  }

  return {
    allowHosts,
    refused,
    allowsHost,
    allowsUrl,
    refuse: (what) => {
      if (!refused.includes(what)) refused.push(what);
    },
    reset: () => {
      refused.length = 0;
    },
  };
}
