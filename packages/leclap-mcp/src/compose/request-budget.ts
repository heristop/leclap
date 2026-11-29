import type { McpServer } from '@modelcontextprotocol/server';
import { inNewRequestBudget } from 'ffmpeg-video-composer';

type Handler = (...call: unknown[]) => unknown;

/**
 * Every tool call is a request of its own (the engine's core/request-budget.ts): the validation, the
 * advisories, label-fit and the render preparation of one call share one expansion budget, so no pass, and
 * no repetition of one, multiplies the work. Concurrent calls never share a budget. Returns the server.
 */
export function budgetToolCalls(server: McpServer): McpServer {
  const register = (Reflect.get(server, 'registerTool') as Handler).bind(server);

  Reflect.set(server, 'registerTool', (...args: unknown[]) => {
    const handler = args.at(-1) as Handler;

    function budgeted(...call: unknown[]): unknown {
      return inNewRequestBudget(() => handler(...call));
    }

    return register(...args.slice(0, -1), budgeted);
  });

  return server;
}
