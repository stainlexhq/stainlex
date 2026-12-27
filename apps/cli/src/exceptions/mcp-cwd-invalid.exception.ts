import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `stainlex mcp --cwd` names something that is not a directory (M11 design v2 §2.4).
 *
 * @remarks
 * Exit `2`, invalid usage: the server refuses to start, rather than failing every later call.
 */
export class McpCwdInvalidException extends DomainException {
  readonly code = 'mcpCwdInvalid';

  readonly exitCode = 2;

  /**
   * @param directory - the absolute path `--cwd` resolved to.
   */
  constructor(readonly directory: string) {
    super(`--cwd ${directory} is not a directory.`, [directory]);
  }
}
