/** A secret-bearing value of `monitors/config.yml`, and where (M17 appendix §B). */
export interface ISettingsSecretSite {
  /** The value as written; `undefined` when the optional key is absent. */
  value: string | undefined;
  /** Mapping keys from the file's root to the value. */
  segments: readonly string[];
}
