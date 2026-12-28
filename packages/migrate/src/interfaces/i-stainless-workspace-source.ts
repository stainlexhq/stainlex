import type { IJsonObject } from '@stainlex/config';

/**
 * A workspace file the import has read (M19 design appendix §5.2, C3–C5): a Stainless one, or an
 * existing `.stainlex/workspace.json` that may need repointing.
 */
export interface IStainlessWorkspaceSource {
  /** The file, absolute. */
  path: string;
  /** The project directory it describes, absolute: the folder holding its own folder, or its own. */
  projectRoot: string;
  /** Its keys, in the file's order. */
  content: IJsonObject;
  /** The config its `stainless_config` names, absolute; `null` when the key is absent. */
  pointedConfigPath: string | null;
}
