import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import type { IRunHistoryScope } from '../interfaces/i-run-history-scope.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';

/**
 * Builds the Warnings of the run history (F48 M17, appendix §E): history fails open, so nothing it raises is an Error.
 */
export class RunHistoryWarningService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  private readonly redaction = new SecretRedactionService();

  /**
   * Builds one Warning.
   *
   * @param code - one of the `Monitor/History*` codes.
   * @param message - what happened; the run's secrets are removed from it.
   * @param scope - the `--history` value the Warning is located at, and the run's secrets.
   * @returns the Warning.
   */
  build(
    code: string,
    message: string,
    { history, redactionSet }: Pick<IRunHistoryScope, 'history' | 'redactionSet'>,
  ): IDiagnostic {
    return this.diagnostics.build(
      code,
      DiagnosticSeverity.warning,
      this.redaction.redact(message, redactionSet),
      { file: history, line: 1, column: 1, keyPath: '' },
    );
  }
}
