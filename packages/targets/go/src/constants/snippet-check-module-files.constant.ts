import {
  type IOutputFile,
  type IToolEnvironmentVariable,
  snippetUnitDirectory,
} from '@stainlex/writer-kit';

/** The module the snippet units form, beside the SDK in a check-only `go.work` (F36, task 717). */
const snippetCheckModulePath = 'stainlex.invalid/snippets';

/**
 * `GOWORK=` (empty): the check runs in the check-only directory, so Go finds the `go.work` it holds
 * by itself, and an empty value makes it look, whatever `GOWORK` the user's environment holds
 * (`off` would hide the workspace, and `GOWORK` accepts no relative path to name it).
 */
export const snippetCheckWorkspaceVariable: IToolEnvironmentVariable = {
  name: 'GOWORK',
  value: '',
};

/** The name of the file each Go snippet unit is written to, in a package directory of its own. */
export const snippetUnitFileName = 'main.go';

/**
 * Builds the unit's path: every snippet is a `package main` program, so each gets a directory.
 *
 * @param stem - the unit's stem.
 * @returns the path, relative to the check-only directory.
 */
export function buildSnippetUnitPath(stem: string): string {
  return `${snippetUnitDirectory}/${stem}/${snippetUnitFileName}`;
}

/**
 * Builds the check-only `go.mod` and `go.work` that compile the snippet units against the SDK.
 *
 * @param goVersion - the SDK's `go` directive.
 * @param sdkPath - the SDK directory: an absolute operating-system path.
 * @returns `go.mod` and `go.work`. The workspace joins the SDK and the units, so the units resolve
 *   the SDK from its tree and its dependencies from the SDK's own `go.sum`, and neither is edited.
 */
export function buildSnippetCheckModuleFiles(
  goVersion: string,
  sdkPath: string,
): readonly IOutputFile[] {
  const sdkDirectory = JSON.stringify(sdkPath.replaceAll('\\', '/'));
  return [
    { path: 'go.mod', content: `module ${snippetCheckModulePath}\n\ngo ${goVersion}\n` },
    { path: 'go.work', content: `go ${goVersion}\n\nuse (\n\t${sdkDirectory}\n\t.\n)\n` },
  ];
}
