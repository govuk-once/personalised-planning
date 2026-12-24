type Fields = Record<string, unknown>;

function traceId(): string | undefined {
  const header = process.env._X_AMZN_TRACE_ID ?? '';
  const parts = header.split(';');
  const root = parts.find(part => part.startsWith('Root=1-'));
  const digits = root?.slice('Root=1-'.length);

  return digits?.replace('-', '');
}

function entryLine(level: string, message: string, fields: Fields): string {
  const entry = {
    level,
    message,
    trace_id: traceId(),
    ...fields,
  };

  return `${JSON.stringify(entry)}\n`;
}

export function log(level: string, message: string, fields: Fields): void {
  process.stdout.write(entryLine(level, message, fields));
}

/** Log from inside the graph server, where stdout carries the MCP protocol. */
export function logToStderr(level: string, message: string, fields: Fields): void {
  process.stderr.write(entryLine(level, message, fields));
}

export interface ToolCall {
  tool:            string;
  arguments:       unknown;
  variant:         string[];
  blockStepByStep: boolean;
  ms:              number;
  returned?:       string[];  // service IDs, life event IDs or URLs the tool returned
  error?:          string;
}

/**
 * Log one tool call from inside the graph server. Writes to stderr, because
 * stdout carries the MCP protocol there.
 */
export function logToolCall(call: ToolCall, write: (line: string) => void = line => process.stderr.write(line)): void {
  const { tool, arguments: args, variant, blockStepByStep, ms, returned, error } = call;
  const fields = {
    tool,
    arguments: args,
    variant: variant.join(','),
    block_step_by_step: blockStepByStep,
    ms,
    ...(error === undefined ? { returned } : { error }),
  };

  write(entryLine(error === undefined ? 'INFO' : 'ERROR', error === undefined ? 'Graph tool returned' : 'Graph tool failed', fields));
}
