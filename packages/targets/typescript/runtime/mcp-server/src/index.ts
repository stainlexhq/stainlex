#!/usr/bin/env node

import { createServer } from './server';
import { serveOverStdio } from './stdio';

serveOverStdio(createServer()).catch((error: unknown) => {
  console.error('The MCP server could not start.', error);
  // Not process.exit(), which could cut off the message above before it is written.
  process.exitCode = 1;
});
