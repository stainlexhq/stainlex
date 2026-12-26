import type { ISdkModel } from '@stainlex/sdk-model';
import type { ITargetWarning } from '@stainlex/writer-kit';

/** Finds something the config's owner should know of the generated MCP server before it is written (F31). */
export interface IMcpWarningFinder {
  /**
   * Lists the findings.
   *
   * @param model - the SDK model, as the TypeScript writer writes it.
   * @returns the findings; none when the config sets no `mcp_server`.
   */
  listWarnings(model: ISdkModel): readonly ITargetWarning[];
}
