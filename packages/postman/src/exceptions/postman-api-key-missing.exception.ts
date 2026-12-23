import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the environment variable that holds the Postman API key is unset or empty (diagnostic
 * `Postman/ApiKeyMissing`).
 *
 * @remarks
 * Exit `2`, a usage fault: checked before any request. The message names the variable, never a value.
 */
export class PostmanApiKeyMissingException extends DomainException {
  readonly code = 'Postman/ApiKeyMissing';

  readonly exitCode = 2;

  /**
   * @param variableName - the environment variable that was read, such as `POSTMAN_API_KEY`.
   */
  constructor(readonly variableName: string) {
    super(
      `The Postman API key is not set: put it in the environment variable ${variableName} (or name another with --api-key-env).`,
      [],
    );
  }
}
