/**
 * What the pipeline measured of the candidate spec and config (rung 1), for
 * the ladder to compare with the repository: hashes of their raw bytes, stainlex's endpoint count
 * and the transformed-spec comparison.
 */
export interface IAdoptionInputCandidate {
  /**
   * Where it came from, for rung 1's trace line: `--spec and --config`, or the config-repo commit
   * rung 4 found (task 620).
   */
  origin: string;
  /** The MD5 of the config's raw bytes, as `config_hash` records it. */
  configMd5: string;
  /** The MD5 of the spec's raw bytes (several files hash as one, as `build` writes it). */
  specMd5: string;
  /** The SHA-256 of a single-file spec's raw bytes; `null` when the spec has several files. */
  specSha256: string | null;
  /**
   * The config file measured, absolute; rung 2 looks for its pre-migration bytes in the git history
   * of the working tree it is in (M19 design §4.6).
   */
  configPath: string;
  /** The git blob id of the config's raw bytes, compared with a config-repo commit's copy (rung 4). */
  configBlobId: string;
  /** The git blob id of a single-file spec's raw bytes; `null` when the spec has several files. */
  specBlobId: string | null;
  /** How many endpoints stainlex binds for (S, C); `null` when the SDK model was not built. */
  configuredEndpointCount: number | null;
  /**
   * Whether stainlex's transformed spec equals the exported transformed spec as parsed data
   * (rung 5); `null` when no exported transformed spec is present.
   */
  transformedSpecMatch: boolean | null;
}
