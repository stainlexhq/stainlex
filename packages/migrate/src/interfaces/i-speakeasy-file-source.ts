import type { IParsedYaml } from '@stainlex/source-positions';

/**
 * One Speakeasy YAML file, read: where it is and what it holds, so a finding can point at a key.
 */
export interface ISpeakeasyFileSource {
  /** The file, absolute and POSIX. */
  filePath: string;
  /** The parsed document, with the position of every node. */
  parsed: IParsedYaml;
}
