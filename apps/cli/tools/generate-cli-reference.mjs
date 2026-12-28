#!/usr/bin/env node
// Generates the CLI reference's generated blocks under `docs/cli/` from the real commander program.
//
// `CliProgramService.describeCommands()` reads every command, argument and option off the program a
// run builds, so the reference cannot list a flag the CLI lacks. This script loads that service
// from source (load-command-docs.mjs), renders each page's block and
// writes only the text between `<!-- generated:start -->` and `<!-- generated:end -->`. A page that
// does not exist is created as a skeleton for the hand-written prose (cli-reference-render.mjs).
// `--check` (run by `pnpm harness`) writes nothing and exits 1 when a block is stale or a page is
// missing.
//
// Usage: node apps/cli/tools/generate-cli-reference.mjs [--check] [--root <dir>]
//   --check  change nothing; list the stale pages and exit 1
//   --root   the repository whose docs/cli is written (default: this repository)

import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { planPages, syncPages } from './cli-reference-render.mjs';
import { loadCommandDocs } from './load-command-docs.mjs';

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url));

const { values } = parseArgs({
  options: { check: { type: 'boolean' }, root: { type: 'string' } },
});
const root = resolve(values.root ?? repositoryRoot);
const { commands, globalOptions, groups, mcpDocs } = await loadCommandDocs();
const stale = await syncPages(
  root,
  planPages(commands, globalOptions, groups, mcpDocs),
  values.check === true,
);

if (values.check === true && stale.length > 0) {
  console.log(
    `${stale.map((page) => `${page}: stale or missing against the CLI`).join('\n')}\nRun \`pnpm docs:cli\` and commit the result.`,
  );
  process.exit(1);
}
console.log(
  values.check === true
    ? `docs/cli is current (${commands.length} commands).`
    : `docs/cli: ${stale.length} page(s) written (${commands.length} commands).`,
);
