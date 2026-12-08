// The network layer of the host guard: Chromium sends every request, redirect hop, popup, worker and WebSocket
// through this proxy, which forwards only to allowed hosts. A page's own scripts cannot step around it, and an IP
// literal or a 302 to another host reaches the same check as the first request.
import http from 'node:http';
import net from 'node:net';
import { hostnameOf, type HostGuard } from './host-guard';

export interface HostProxy {
  port: number;
  close(): Promise<void>;
}

const HOP_HEADERS = ['proxy-connection', 'proxy-authorization'];

function unbracket(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '');
}

function forward(guard: HostGuard, req: http.IncomingMessage, res: http.ServerResponse): void {
  let target: URL;

  try {
    target = new URL(req.url ?? '');
  } catch {
    req.socket.destroy();

    return;
  }

  // A refusal drops the connection: the browser sees a failed load, never a page from the refused host.
  if (target.protocol !== 'http:' || !guard.allowsHost(target.hostname)) {
    guard.refuse(target.origin);
    req.socket.destroy();

    return;
  }

  const headers = { ...req.headers };

  for (const name of HOP_HEADERS) delete headers[name];

  const upstream = http.request(
    {
      host: unbracket(target.hostname),
      port: Number(target.port) || 80,
      method: req.method,
      path: `${target.pathname}${target.search}`,
      headers,
    },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    }
  );

  upstream.on('error', () => {
    res.destroy();
  });
  req.pipe(upstream);
}

function tunnel(
  guard: HostGuard,
  req: http.IncomingMessage,
  client: net.Socket,
  head: Buffer,
  open: Set<net.Socket>
): void {
  const authority = req.url ?? '';
  const hostname = hostnameOf(authority);

  if (!hostname || !guard.allowsHost(hostname)) {
    guard.refuse(authority);
    client.end('HTTP/1.1 403 Forbidden\r\n\r\n');

    return;
  }

  const port = Number(new URL(`http://${authority}`).port) || 443;
  const upstream = net.connect(port, unbracket(hostname), () => {
    open.add(client).add(upstream);
    upstream.on('close', () => {
      open.delete(upstream);
      open.delete(client);
    });
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
  });

  upstream.on('error', () => {
    client.destroy();
  });
  client.on('error', () => {
    upstream.destroy();
  });
}

export async function startHostProxy(guard: HostGuard): Promise<HostProxy> {
  // CONNECT tunnels are hijacked from the server: closing it must end them too.
  const tunnels = new Set<net.Socket>();
  const server = http.createServer((req, res) => {
    forward(guard, req, res);
  });

  server.on('connect', (req, client, head) => {
    tunnel(guard, req, client as net.Socket, head, tunnels);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  // A proxy nobody closed must not keep the process alive.
  server.unref();

  const { port } = server.address() as net.AddressInfo;

  return {
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();

        for (const socket of tunnels) socket.destroy();
        server.close(() => {
          resolve();
        });
      }),
  };
}
