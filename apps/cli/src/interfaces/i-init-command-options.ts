import type { ImportSource } from '@stainlex/core';

/**
 * The flags of `stainlex init`, as commander parses them (F42). `--spec` is the global flag.
 */
export interface IInitCommandOptions {
  /** `--org`: the name `<ORG>` and `organization.name` take; the spec's `info.title` when absent. */
  org?: string;
  /** `--target`: the targets to enable, one entry per flag; empty for TypeScript only. */
  target: string[];
  /** `--from <source>`: the project to import; absent to detect it (M19 design §3.1). */
  from?: ImportSource;
  /** `--allow-dirty`: back up and change files git cannot restore (M19 design §3.3). */
  allowDirty: boolean;
  /** `--api <name>`: the API to import when the source holds several. */
  api?: string;
}
