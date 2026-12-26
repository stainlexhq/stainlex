import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a tool call's input does not match the tool's schema (M11 design v2 §5.1).
 *
 * @remarks
 * Exit `2`, invalid usage. It never reaches the CLI's own error path: the call answers it as a tool error, so the agent
 * can correct the input and call again.
 */
export class McpToolInputInvalidException extends DomainException {
  readonly code = 'mcpToolInputInvalid';

  readonly exitCode = 2;

  /**
   * @param tool - the tool called.
   * @param problem - the field, what is wrong with it, and what to send or which flag to restart with.
   */
  constructor(
    readonly tool: string,
    problem: string,
  ) {
    super(problem);
  }
}
