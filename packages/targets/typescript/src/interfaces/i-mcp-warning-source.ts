import type { ISdkModel } from '@stainlex/sdk-model';
import type { ITargetWarning } from '@stainlex/writer-kit';

/** A service that finds what the config's owner should know of the generated MCP server (F31, M9). */
export interface IMcpWarningSource {
  /**
   * Lists the warnings.
   *
   * @param model - the SDK model, as the TypeScript writer writes it.
   * @returns the warnings, in the same order on every run; none when the config sets no `mcp_server`.
   */
  listWarnings(model: ISdkModel): readonly ITargetWarning[];
}
