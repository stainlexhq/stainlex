import type { IMcpServerModel, ISdkModel } from '@stainlex/sdk-model';
import type { ISdkJson } from '@stainlex/writer-kit';

/**
 * What the file builders of the generated MCP server read (F31, M8 task 727).
 */
export interface IMcpServerFileRequest {
  /** The server's own options, `model.typescriptTarget.mcpServer`, known to be set. */
  mcpServer: IMcpServerModel;
  /** The SDK model, as the TypeScript writer writes it. */
  model: ISdkModel;
  /** The build's SDKJSON, which the docs index is projected from. */
  sdkJson: ISdkJson;
}
