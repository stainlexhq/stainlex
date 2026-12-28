import type { ImportSource } from '@stainlex/migrate';

/**
 * The project an import reads, as `--config` and `--from` name it.
 */
export interface INamedProject {
  /** Where the project is, absolute. */
  projectDirectory: string;
  /** The source to import, or `null` to detect it. */
  from: ImportSource | null;
}
