import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv-provider.js';
import type { Logger } from 'pino';

import { CodeRunPlaces } from './code-run-places';
import { createCodeTool } from './code-tool';
import { createDocsSearchTool } from './docs-search-tool';
import { endpointLimits } from './endpoint-limits';
import { loadEndpointTools } from './endpoint-tools-file';
import type { ServerOptions } from './options';
import { generatedTools } from './server-settings';
import { type CreateServer, prepareToolServer } from './tool-server';

/** The version of this package. It is read at start, because a release changes it after the server was generated. */
const { version } = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as {
  version: string;
};

/**
 * Prepares the server that runs on Node, with every tool it was generated with.
 *
 * @throws Error when the options leave no tool to offer.
 */
export function prepareServer(options: ServerOptions, logger: Logger): Promise<CreateServer> {
  // One for the whole process, however many connections it has.
  const places = new CodeRunPlaces(options.maxCodeRuns);
  const endpointPlaces = new CodeRunPlaces(options.maxCodeRuns * endpointLimits.callsPerCodeRun);
  return prepareToolServer(options, logger, {
    version,
    offeredTools: [...generatedTools, 'endpoints'],
    createCodeTool: (policy, clientSource, caller) =>
      createCodeTool(policy, clientSource, (signal) => places.take(caller, signal)),
    loadDocsSearchTool: () => createDocsSearchTool(options.docsDir),
    loadEndpointTools,
    takeEndpointPlace: (caller, signal) => endpointPlaces.take(caller, signal),
    validator: new AjvJsonSchemaValidator(),
  });
}
