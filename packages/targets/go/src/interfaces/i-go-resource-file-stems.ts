/** What a resource's files are named, without `.go` or `_test.go` (M8 task 736). */
export interface IGoResourceFileStems {
  /** Its source file's name, for example `card`. */
  source: string;
  /** Its test file's name, the source's unless a test of the SDK's own takes it. */
  test: string;
}
