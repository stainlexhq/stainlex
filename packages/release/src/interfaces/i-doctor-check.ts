/**
 * One secret or variable the release doctor checks is set before a release (F39): the variable
 * `bin/check-release-environment` tests, as the publish step reads it (release workflow observed,
 * §5.5: the doctor checks exactly the variables the publish step uses).
 */
export interface IDoctorCheck {
  /** The registry whose publish step reads the variable, for example `npm`. */
  readonly registry: string;
  /** The environment variable, for example `NPM_TOKEN`. */
  readonly variableName: string;
  /** Whether the repository holds it as a variable, which anyone may read, and not as a secret. */
  readonly isRepositoryVariable?: boolean;
  /**
   * The GitHub environment of the publish job that reads the variable, or `null` for none: the
   * release doctor runs in it, so a secret held in that environment is visible to the check.
   */
  readonly releaseEnvironment: string | null;
}
