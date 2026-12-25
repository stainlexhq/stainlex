#!/usr/bin/env node

import { parseArgs } from 'node:util';

import { createDocsSearchTool } from './docs-search-tool';
import { createServer } from './server';
import { serveOverStdio } from './stdio';

/** Starts the server. `--docs-dir <folder>` adds a folder of Markdown files to the documentation search. */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'docs-dir': { type: 'string' } } });
  const docsSearchTool = await createDocsSearchTool(values['docs-dir']);
  await serveOverStdio(createServer(docsSearchTool));
}

main().catch((error: unknown) => {
  console.error('The MCP server could not start.', error);
  // Not process.exit(), which could cut off the message above before it is written.
  process.exitCode = 1;
});
