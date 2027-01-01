/**
 * How one target's generated mock tests are written as skipped under `settings.disable_mock_tests`,
 * and what switches such a test on (F46, T3).
 */
export interface ISkippedTestRule {
  /** The target, as the surface readers name it (`go`, `typescript`). */
  readonly target: string;
  /** Matches the path of a generated test file, relative to the SDK with forward slashes. */
  readonly filePattern: RegExp;
  /** Matches each skip in such a file; global. */
  readonly skipPattern: RegExp;
  /** What replaces a skip, as `String.replaceAll` reads it. */
  readonly replacement: string;
}
