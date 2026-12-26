import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, parse } from 'node:path';

import { readDocsFolder } from './docs-folder';
import { createSearchTool, type MethodEntry, type Readme } from './docs-search';
import type { McpTool } from './mcp-tool';

/** Where this server's own documentation is: `docs-index.json`, and a README per language in `readmes/`. */
const bundledDocsDirectory = join(__dirname, '..', 'src');

/**
 * Loads the documentation and creates the tool that searches it.
 *
 * @param docsDirectory - a folder whose Markdown files are searched too.
 */
export async function createDocsSearchTool(docsDirectory?: string): Promise<McpTool> {
  const indexText = await readFile(join(bundledDocsDirectory, 'docs-index.json'), 'utf8');
  return createSearchTool({
    methods: JSON.parse(indexText) as MethodEntry[],
    readmes: await readBundledReadmes(),
    pages: docsDirectory === undefined ? [] : await readDocsFolder(docsDirectory),
  });
}

/** Reads the README written with this server for each language, in the order of their names. */
async function readBundledReadmes(): Promise<Readme[]> {
  const directory = join(bundledDocsDirectory, 'readmes');
  if (!existsSync(directory)) {
    return [];
  }
  const names = (await readdir(directory)).sort();
  return Promise.all(
    names.map(async (name) => ({
      language: parse(name).name,
      content: await readFile(join(directory, name), 'utf8'),
    })),
  );
}
