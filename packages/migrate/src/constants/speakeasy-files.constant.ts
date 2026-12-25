import { stainlexDirectoryName } from '@stainlex/config';

/** The folder Speakeasy keeps its configuration in, relative to the SDK repository (from Speakeasy §1). */
export const speakeasyDirectoryName = '.speakeasy';

/** The project's workflow file, relative to the project directory. */
export const speakeasyWorkflowFileName = `${speakeasyDirectoryName}/workflow.yaml`;

/** The generation config, relative to the project directory or to a target's output directory. */
export const speakeasyGenFileName = `${speakeasyDirectoryName}/gen.yaml`;

/** The generation lock: read for the released version and the repository URL, never copied. */
export const speakeasyGenLockFileName = `${speakeasyDirectoryName}/gen.lock`;

/** The ignore file, relative to the project directory or to a target's output directory. */
export const genignoreFileName = '.genignore';

/** The generated config the import writes, relative to the project directory. */
export const importedConfigFileName = 'stainlex.yml';

/** The workspace file the import writes, relative to the project directory. */
export const importedWorkspaceFileName = `${stainlexDirectoryName}/workspace.json`;

/** The key an Overlay 1.0 document opens with, which tells an overlay file from the other YAML in `.speakeasy/`. */
export const overlayVersionKey = 'overlay';

/** The directory an import writes an SDK to when the source's output is the repository root, as `init` does. */
export const importedOutputDirectory = 'sdks';
