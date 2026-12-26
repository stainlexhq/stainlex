#!/usr/bin/env node

import { createLogger } from './logger';
import { readCommandLine } from './options';
import { prepareServer } from './server';
import { credentialNames } from './server-settings';
import { serveOverStdio } from './stdio';

/** Starts the server as its command line and environment ask. `--help` lists the options. */
async function main(): Promise<void> {
  const options = readCommandLine(process.argv.slice(2));
  if (options.transport === 'http') {
    throw new Error('This version of the server does not serve HTTP. Use --transport=stdio.');
  }
  const logger = createLogger({ ...options, credentialNames });
  const createServer = await prepareServer(options, logger);
  await serveOverStdio(createServer(), logger);
}

main().catch((error: unknown) => {
  // The message says what to change. The stack is about this program's code, so it would only hide that.
  console.error(`The MCP server could not start. ${error instanceof Error ? error.message : String(error)}`);
  // Not process.exit(), which could cut off the message above before it is written.
  process.exitCode = 1;
});
