import type { IOutputFile } from '@stainlex/writer-kit';

import type { IMcpServerFileRequest } from './i-mcp-server-file-request.js';

/**
 * Builds some of the files the generated MCP server adds to the SDK (F31, M8 task 727).
 *
 * @remarks
 * The seam M9 extends: each of its `mcp-*.service.ts` file services implements this and is added to the
 * list in `typescript-mcp.module.ts`. No two builders write one path.
 */
export interface IMcpServerFileBuilder {
  /**
   * Builds the files this builder owns.
   *
   * @param request - the server's options, the SDK model and SDKJSON.
   * @returns the files, at POSIX paths relative to the SDK's root, such as
   *   `packages/mcp-server/src/index.ts` or `bin/docker-tags`, in the same order on every run (P3). A TypeScript
   *   file (`.ts`, `.cts`) needs no header and no formatting: `McpServerWriterService` gives it both.
   */
  buildFiles(request: IMcpServerFileRequest): Promise<readonly IOutputFile[]>;
}
