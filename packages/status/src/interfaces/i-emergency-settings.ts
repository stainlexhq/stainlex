/** What writing without the admin is told once (F50, design part 1 §5.4). */
export interface IEmergencySettings {
  /** The version of stainlex. */
  generator: string;
  /** What the person typed after `stainlex`, for the line that a newer version must be run with. Never a secret. */
  commandArguments: readonly string[];
  /** What to type after `stainlex` to publish what is on record already, with the same store: `status publish …`. */
  publishArguments: readonly string[];
}
