import { statusConfigSchema } from '@stainlex/status';
import type { Command } from 'commander';

import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Adds `stainlex status schema` to the `status` group (F50, design appendix §C).
 */
export class StatusSchemaCommandService {
  /**
   * @param diagnosticsReporterService - prints the schema.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Adds `schema`: prints the JSON Schema that `status.yml` is checked against. It reads no file.
   *
   * @param status - the `status` command.
   */
  register(status: Command): void {
    status
      .command('schema')
      .summary('Print the JSON schema of status.yml.')
      .description(
        'Print the JSON Schema of `status.yml`, the file that holds the addresses, stores and sign-in of your status page. Use it to check the file in your editor.',
      )
      .action(() => {
        this.diagnosticsReporterService.reportSchema(statusConfigSchema);
      });
  }
}
