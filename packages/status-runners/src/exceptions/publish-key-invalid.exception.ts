import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a target is given a key that cannot be one safe path of a folder (F50, design part 1 §5.1).
 *
 * @remarks
 * Nothing is read, written or deleted. The key is quoted as JSON, so a control character in it cannot reach a terminal.
 */
export class PublishKeyInvalidException extends DomainException {
  readonly code = 'invalidPublishKey';

  readonly exitCode = 1;

  /** @param key - the key given. */
  constructor(readonly key: string) {
    super(
      `${JSON.stringify(key)} cannot be a file of the published page: use letters, digits, "-" and "_", with "/" between folders and dots only in the last part.`,
    );
  }
}
