/**
 * Where a bundle target's files go and what the runner allows (F48, M16 appendix §B.1, design §6).
 */
export interface IBundleTargetLayout {
  /** The directory the runtime and the data module go in, relative to the output directory; `''` for the root. */
  functionDirectory: string;
  /** Whether the target runs `before` and `after` scripts (through the Deno layer). */
  areScriptsSupported: boolean;
  /** Whether the target sends email over SMTP (raw TCP); Workers has none and refuses an email channel. */
  isEmailSupported: boolean;
  /** The most unzipped bytes the runner accepts for what the bundle counts. */
  sizeLimitBytes: number;
  /** The limit as the refusal names it, such as `250 MiB unzipped for a function and its layers (AWS Lambda)`. */
  sizeLimitText: string;
}
