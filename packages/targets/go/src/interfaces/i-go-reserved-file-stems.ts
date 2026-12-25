/** The root-package file names the SDK keeps for itself, without `.go` or `_test.go` (M8 task 736). */
export interface IGoReservedFileStems {
  /** The source files' names. */
  source: ReadonlySet<string>;
  /** The test files' names. */
  test: ReadonlySet<string>;
}
