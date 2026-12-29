import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { upgradeStepNeededCode } from '../constants/run-history.constant.js';
import type { IRunHistoryScope } from '../interfaces/i-run-history-scope.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';

/**
 * Builds the diagnostics of the run history (F48 M17, appendix §E): history fails open, so none is an Error.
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
    return this.buildAt(DiagnosticSeverity.warning, code, message, { history, redactionSet });
  }

  /**
   * Builds the Note that all works as before, and that something new needs a step from the user.
   *
   * @param message - what works, what does not yet, and the step; the run's secrets are removed from it.
   * @param scope - the `--history` value the Note is located at, and the run's secrets.
   * @returns the Note, which never marks the monitor as impaired.
   */
  buildUpgradeNote(
    message: string,
    scope: Pick<IRunHistoryScope, 'history' | 'redactionSet'>,
  ): IDiagnostic {
    return this.buildAt(DiagnosticSeverity.note, upgradeStepNeededCode, message, scope);
  }

  private buildAt(
    severity: DiagnosticSeverity,
    code: string,
    message: string,
    { history, redactionSet }: Pick<IRunHistoryScope, 'history' | 'redactionSet'>,
  ): IDiagnostic {
    return this.diagnostics.build(code, severity, this.redaction.redact(message, redactionSet), {
      file: history,
      line: 1,
      column: 1,
      keyPath: '',
    });
  }
}
