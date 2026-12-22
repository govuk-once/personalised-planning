/**
 * logged-tool.ts — Log each graph tool call with what it returned
 *
 * A handler returns its MCP content plus `returned`: the service IDs, life event
 * IDs or URLs it gave back. logged() logs them with the variant, blocking flag,
 * duration and trace ID (tool-log.ts), and passes only the content on. A handler
 * that throws is logged with the error and the error is re-thrown.
 */

import { graphSettings } from './graph-variants.js';
import { logToolCall } from './tool-log.js';

export type ToolReply = { content: { type: 'text'; text: string }[]; returned: string[] };

export function logged<A>(
  tool: string,
  handler: (args: A) => Promise<ToolReply>,
  write?: (line: string) => void,
) {
  return async (args: A) => {
    const { variants, blockStepByStep } = graphSettings();
    const startMs = Date.now();
    const call = { tool, arguments: args, variant: variants, blockStepByStep };
    try {
      const { content, returned } = await handler(args);
      logToolCall({ ...call, ms: Date.now() - startMs, returned }, write);
      return { content };
    } catch (err) {
      logToolCall({ ...call, ms: Date.now() - startMs, error: String(err) }, write);
      throw err;
    }
  };
}
