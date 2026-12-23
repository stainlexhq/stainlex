import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when two SDK environments would write the same environment file (F49, design §3.5): their names differ but
 * reduce to the same file-name slug, such as `Production` and `production!`.
 *
 * @remarks
 * Exit `2`, invalid usage: the fix is to rename one environment in the config; writing one file over the other would
 * lose an environment without a word.
 */
export class PostmanEnvironmentNamesCollideException extends DomainException {
  readonly code = 'Postman/EnvironmentNamesCollide';

  readonly exitCode = 2;

  /**
   * @param firstName - the first environment's name.
   * @param secondName - the later environment whose file name is the same.
   * @param fileName - the file both would write.
   */
  constructor(firstName: string, secondName: string, fileName: string) {
    super(
      `The environments "${firstName}" and "${secondName}" would both be written to ${fileName}. Rename one of them in the config.`,
    );
  }
}
