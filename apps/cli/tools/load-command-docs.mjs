// Loads the CLI's command records from source, for the generators that write docs from them (`generate-cli-reference.mjs`
// and `generate-agent-skill.mjs`): the `source` condition, as `bundle-cli.mjs` uses, through `source-loader.mjs`.

import { register } from 'node:module';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));

/**
 * Reads the command records and global flags from the CLI's source.
 *
 * The pipeline is a stub: describing the commands registers them and never runs one.
 *
 * @returns {Promise<{ commands: readonly import('../src/interfaces/i-cli-command-doc.js').ICliCommandDoc[], globalOptions: readonly import('../src/interfaces/i-cli-option-doc.js').ICliOptionDoc[], groups: readonly import('../src/interfaces/i-cli-command-group.js').ICliCommandGroup[], mcpDocs: import('../src/interfaces/i-cli-mcp-docs.js').ICliMcpDocs }>}
 */
export async function loadCommandDocs() {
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
  const { McpToolCatalogueService } = await import(
    sourceUrl('services/mcp-tool-catalogue.service.ts')
  );
  const { stainlexVersion } = await import(
    sourceUrl('../../../packages/core/src/constants/stainlex-version.constant.ts')
  );
  const commands = await service.describeCommands();
  const globalOptions = await service.describeGlobalOptions();
  return {
    groups: cliCommandGroups,
    commands,
    globalOptions,
    mcpDocs: {
      version: stainlexVersion,
      accesses: new McpToolCatalogueService().describeAccess(
        commands,
        globalOptions,
        cliCommandGroups,
      ),
    },
  };
}
