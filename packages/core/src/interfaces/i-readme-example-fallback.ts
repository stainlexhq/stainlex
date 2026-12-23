/**
 * One README example method `--skip-unsupported` left out of a target's SDK, and the method its
 * README examples call instead (task 1367, ruling RD-1): one `ReadmeExample/MethodSkipped` Warning.
 */
export interface IReadmeExampleFallback {
  /** The target whose SDK leaves the method out, for example `python`. */
  target: string;
  /** The skipped method, as its resource path and name, dot-joined (`pets.retrieve`). */
  skippedMethod: string;
  /**
   * The method the examples call instead, dot-joined; `null` when the SDK has no written method
   * that needs no argument, so the examples are left out of the README.
   */
  fallbackMethod: string | null;
  /** The `readme.example_requests` slots that called the skipped method, in the model's order. */
  slots: readonly string[];
}
