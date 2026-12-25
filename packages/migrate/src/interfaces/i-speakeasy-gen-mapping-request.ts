import type { ISpeakeasyGenFile } from './i-speakeasy-gen-file.js';

/**
 * What `SpeakeasyGenMappingService` maps: one `gen.yaml` for one target.
 */
export interface ISpeakeasyGenMappingRequest {
  /** The `gen.yaml` of the target's directory. */
  gen: ISpeakeasyGenFile;
  /** The target's language, such as `python`; it names the language block that is read. */
  targetKind: string;
  /** The repository URL from `gen.lock`, which `generation.repoUrl` overrides; or `null`. */
  lockRepoUrl: string | null;
}
