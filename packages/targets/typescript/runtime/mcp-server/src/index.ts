#!/usr/bin/env node

import { serveOverHttp } from './http';
import { createLogger } from './logger';
import { readCommandLine } from './options';
import { prepareServer } from './server';
import { credentialNames } from './server-settings';
import { serveOverStdio } from './stdio';

/** Starts the server as its command line and environment ask. `--help` lists the options. */
async function main(): Promise<void> {
  const options = readCommandLine(process.argv.slice(2));
  const logger = createLogger({ ...options, credentialNames });
  const createServer = await prepareServer(options, logger);
  if (options.transport === 'http') {
    await serveOverHttp(options, createServer, logger);
  } else {
    await serveOverStdio(await createServer(), logger);
  }
}

main().catch((error: unknown) => {
  // The message says what to change. The stack is about this program's code, so it would only hide that.
  console.error(`The MCP server could not start. ${error instanceof Error ? error.message : String(error)}`);
  // Not process.exit(), which could cut off the message above before it is written.
  process.exitCode = 1;
});
