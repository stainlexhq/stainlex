import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `stainlex mcp --toolsets` names a toolset that is not a command group (M11 design v2 §2.4).
 *
 * @remarks
 * Exit `2`, invalid usage. The message lists every valid slug, so the next attempt can succeed.
 */
export class McpToolsetUnknownException extends DomainException {
  readonly code = 'mcpToolsetUnknown';

  readonly exitCode = 2;

  /**
   * @param toolset - the slug that names no group.
   * @param validToolsets - every group's slug, in group order.
   */
  constructor(
    readonly toolset: string,
    readonly validToolsets: readonly string[],
  ) {
    super(`--toolsets ${toolset} is not a toolset; use all or any of ${validToolsets.join(', ')}.`);
  }
}
