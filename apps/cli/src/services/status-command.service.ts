import type { Command } from 'commander';

import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { StatusSchemaCommandService } from './status-schema-command.service.js';

/**
 * Adds the `stainlex status` command group to the program (F50, design appendix §C); each subcommand is its own
 * service, so no two of them share a file.
 */
export class StatusCommandService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Adds `status` and its subcommands to the program.
   *
   * @param program - the program with its global flags.
   */
  register(program: Command): void {
    const status = program
      .command('status')
      .summary('Run a status page on your own host.')
      .description(
        'Run a status page on your own host. The page is plain files in a store that readers open directly, so it stays up when your product is down.',
      );
    new StatusSchemaCommandService(this.diagnosticsReporterService).register(status);
  }
}
