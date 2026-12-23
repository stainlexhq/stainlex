/**
 * What `stainlex postman setup` reads from the environment, resolved once by core's `EnvService` (design §2.5), so
 * setup writes the directory `generate` reads.
 */
export interface IPostmanConverterSetupEnvironment {
  /**
   * The directory the converter is installed into (`STAINLEX_POSTMAN_CONVERTER_DIR`, default
   * `<cache>/postman-converter/6.4.6`), absolute.
   */
  readonly converterDirectory: string;
  /** The registry npm fetches from (`NPM_CONFIG_REGISTRY`), or `null` to leave npm's own setting alone. */
  readonly npmRegistry: string | null;
}
