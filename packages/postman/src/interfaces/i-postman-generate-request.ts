import type { IMonitorBuildSource } from '@stainlex/monitor';

/** What `postman generate` asks for (F49, design §3.1). */
export interface IPostmanGenerateRequest {
  /** Where the SDK model and the spec the collection is built from come from. */
  buildSource: IMonitorBuildSource;
  /** The `--out` directory (default `postman/`), as given. */
  outputDirectory: string;
  /** Whether `--dry-run` is on: list the files, write none. */
  isDryRun: boolean;
}
