import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { completeSchemas, type EndpointTool, type EndpointToolFile } from './endpoint-tools';

/** Where the build puts the list of tools; `tsc` does not copy it to `dist`. */
const toolFile = join(__dirname, '..', 'src', 'endpoint-tools.json');

/** Reads the tools, one for each method the server was generated with. */
export async function loadEndpointTools(): Promise<readonly EndpointTool[]> {
  return completeSchemas(JSON.parse(await readFile(toolFile, 'utf8')) as EndpointToolFile);
}
