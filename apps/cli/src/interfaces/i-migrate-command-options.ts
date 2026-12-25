import type { ImportSource } from '@stainlex/core';

/**
 * The flags of `stainlex migrate`, as commander parses them (F46, F42).
 */
export interface IMigrateCommandOptions {
  /** `--out <dir>`: the directory the Markdown and the JSON report are both written to; absent to write neither. */
  out?: string;
  /** `--write`: apply the import, exactly as `init` does (M19 design §3.2). */
  write: boolean;
  /** `--from <source>`: the source to import or preview; absent to detect it. */
  from?: ImportSource;
  /** `--api <name>`: the API to import when the project holds several. */
  api?: string;
  /** `--org <name>`: the organization to write; the project's, else the spec's title, when absent. */
  org?: string;
  /** `--target <target>`, repeatable: the targets of a project that names none. */
  target: string[];
  /** `--allow-dirty`: back up and change files git cannot restore (M19 design §3.3). */
  allowDirty: boolean;
  /** `--check-export`: also check the Stainless export (F46, M7 appendix §B). */
  checkExport: boolean;
  /** `--repo <path>`, repeatable: a mirrored repository to check; needs `--check-export`. */
  repo: string[];
  /** `--config-repo <path>`: the repository the config was cloned from; needs `--check-export`. */
  configRepo?: string;
  /** `--transformed-spec <path>`: the exported transformed spec; needs `--check-export`. */
  transformedSpec?: string;
  /** `--build-record <path>`: the exported build record; needs `--check-export`. */
  buildRecord?: string;
}
