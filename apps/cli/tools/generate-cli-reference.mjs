#!/usr/bin/env node
// Generates the CLI reference's generated blocks under `docs/cli/` from the real commander program.
//
// `CliProgramService.describeCommands()` reads every command, argument and option off the program a
// run builds, so the reference cannot list a flag the CLI lacks. This script loads that service
// from source (`source-loader.mjs`, the `source` condition as `bundle-cli.mjs` uses), renders each page's block and
// writes only the text between `<!-- generated:start -->` and `<!-- generated:end -->`. A page that
// does not exist is created as a skeleton for the hand-written prose (cli-reference-render.mjs).
// `--check` (run by `pnpm harness`) writes nothing and exits 1 when a block is stale or a page is
// missing.
//
// Usage: node apps/cli/tools/generate-cli-reference.mjs [--check] [--root <dir>]
//   --check  change nothing; list the stale pages and exit 1
//   --root   the repository whose docs/cli is written (default: this repository)

import { register } from 'node:module';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { planPages, syncPages } from './cli-reference-render.mjs';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const repositoryRoot = resolve(packageRoot, '..', '..');

/**
 * Reads the command records and global flags from the CLI's source.
 *
 * The pipeline is a stub: describing the commands registers them and never runs one.
 *
 * @returns {Promise<{ commands: readonly import('../src/interfaces/i-cli-command-doc.js').ICliCommandDoc[], globalOptions: readonly import('../src/interfaces/i-cli-option-doc.js').ICliOptionDoc[], groups: readonly import('../src/interfaces/i-cli-command-group.js').ICliCommandGroup[] }>}
 */
async function loadCommandDocs() {
  register('./source-loader.mjs', import.meta.url);
  const sourceUrl = (path) => pathToFileURL(resolve(packageRoot, 'src', path)).href;
  const { createDiagnosticsModule } = await import('@stainlex/diagnostics');
  const { CliProgramService } = await import(sourceUrl('services/cli-program.service.ts'));
  const { DiagnosticsReporterService } = await import(
    sourceUrl('services/diagnostics-reporter.service.ts')
  );
  const { ExitCodeService } = await import(sourceUrl('services/exit-code.service.ts'));
  const { processOutputStreams } = await import(
    sourceUrl('constants/process-output-streams.constant.ts')
  );
  const { diagnosticJsonService } = createDiagnosticsModule();
  const service = new CliProgramService(
    () => ({ version: '0.0.0' }),
    new DiagnosticsReporterService(diagnosticJsonService, undefined, processOutputStreams),
    new ExitCodeService(),
    process,
  );
  const { cliCommandGroups } = await import(sourceUrl('constants/cli-command-groups.constant.ts'));
  return {
    groups: cliCommandGroups,
    commands: service.describeCommands(),
    globalOptions: service.describeGlobalOptions(),
  };
}

const { values } = parseArgs({
  options: { check: { type: 'boolean' }, root: { type: 'string' } },
});
const root = resolve(values.root ?? repositoryRoot);
const { commands, globalOptions, groups } = await loadCommandDocs();
const stale = await syncPages(
  root,
  planPages(commands, globalOptions, groups),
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
