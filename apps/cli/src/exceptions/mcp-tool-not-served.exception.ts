import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a call names a tool this server does not list (M11 design v2 §5.1).
 *
 * @remarks
 * The server answers it as JSON-RPC `-32602`, as MCP does for an unknown tool.
 */
export class McpToolNotServedException extends DomainException {
  readonly code = 'mcpToolNotServed';

  readonly exitCode = 2;

  /**
   * @param tool - the tool the call named.
   * @param flags - the flags that would serve it, or `null` when no flags do.
   */
  constructor(
    readonly tool: string,
    readonly flags: string | null,
  ) {
    super(
      flags === null
        ? `${tool} is not a stainlex tool; tools/list names the ones this server has.`
        : `${tool} is not served with these flags; restart the server with ${flags}.`,
    );
  }
}
