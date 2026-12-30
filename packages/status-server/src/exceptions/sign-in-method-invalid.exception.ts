import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a sign-in method of `status.yml` would let strangers in, or its issuer answers as someone else (F50, design
 * part 2 §9.2). The method cannot be used until the file is corrected; the others go on.
 */
export class SignInMethodInvalidException extends DomainException {
  readonly code = 'Status/SignInMethodInvalid';

  readonly exitCode = 1;

  /**
   * @param setting - the setting, such as `signIn.microsoft.tenantId`.
   * @param problem - what is wrong with it and what to write, as the rest of a sentence. It repeats no value.
   */
  constructor(setting: string, problem: string) {
    super(`${setting} ${problem}`);
  }
}
