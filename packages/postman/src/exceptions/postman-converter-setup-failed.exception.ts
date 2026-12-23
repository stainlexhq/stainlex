import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `stainlex postman setup` cannot install the pinned converter (F49, design §2.5): `npm ci` did not start,
 * ran past its time limit or exited non-zero (an integrity that differs from the lock among them), the installed
 * `openapi-to-postmanv2` is not the pin, `NPM_CONFIG_REGISTRY` is not an http or https URL, or the target is a path
 * setup did not create.
 *
 * @remarks
 * Exit `1`. Nothing is trusted after it: the marker is written only after everything else is in place. The message
 * never carries a credential: every URL in it is without its user name, password, query and fragment.
 */
export class PostmanConverterSetupFailedException extends DomainException {
  readonly code = 'Postman/ConverterSetupFailed';

  readonly exitCode = 1;

  /**
   * @param reason - what failed, one sentence, already without credentials.
   * @param reportedPaths - every absolute path `reason` names.
   */
  constructor(reason: string, reportedPaths: readonly string[] = []) {
    super(`The Postman converter was not set up: ${reason}`, reportedPaths);
  }
}
