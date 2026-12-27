/**
 * Raised when the snippet check's compiler run fails without naming a snippet unit, so no failure
 * can be attributed to a method (F36, M8 task 717).
 *
 * @remarks
 * Deliberately not a `DomainException`, as `ReadmeBlockCheckOutputException` is not: the units and
 * their configs are stainlex's own and the SDK already passed its lint step, so output the check
 * cannot read (a config error, a crash) is a fault in stainlex. Reporting it as an internal fault
 * (exit `3`) keeps a snippet's failure from being dropped silently.
 */
export class SnippetCheckOutputException extends Error {
  /**
   * @param reason - how the run ended and the start of what it printed.
   */
  constructor(readonly reason: string) {
    super(`The snippet check could not read its compiler run: ${reason}`);
    this.name = new.target.name;
  }
}
