import type { IFoundStainlessFile, IJsonObject } from '@stainlex/config';

/**
 * A Stainless workspace file the import has read (M19 design appendix §5.2, C3–C5).
 */
export interface IStainlessWorkspaceSource {
  /** The file and the catalogue entry it matched. */
  file: IFoundStainlessFile;
  /** The project directory it describes, absolute: the folder holding its own folder, or its own. */
  projectRoot: string;
  /** Its keys, in the file's order. */
  content: IJsonObject;
  /** The config its `stainless_config` names, absolute; `null` when the key is absent. */
  pointedConfigPath: string | null;
}
