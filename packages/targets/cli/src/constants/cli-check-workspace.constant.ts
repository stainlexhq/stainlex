import type { ICliModuleIdentity } from '../interfaces/i-cli-module-identity.js';

/** The name of the workspace file, which Go looks for from the folder it runs in. */
export const checkWorkspaceFileName = 'go.work';

/**
 * Writes the `go.work` that builds a CLI against a Go SDK that is not published (M10 design §4.4). It lies
 * outside the CLI, whose own `go.mod` then stays as its users get it.
 *
 * @param identity - the CLI's Go module and the SDK's.
 * @param cliPath - the CLI's folder, an absolute path as the operating system writes it: Go matches the
 *   folder it runs in against no other spelling.
 * @param sdkPath - the Go SDK's folder, the same.
 * @returns the file's text. The version the CLI requires is replaced too: Go reads its `go.mod` even when
 *   the workspace holds the module.
 */
export const renderCheckWorkspace = (
  { goVersion, sdkModulePath, sdkVersion }: ICliModuleIdentity,
  cliPath: string,
  sdkPath: string,
): string =>
  [
    `go ${goVersion}`,
    '',
    'use (',
    `\t${JSON.stringify(cliPath)}`,
    `\t${JSON.stringify(sdkPath)}`,
    ')',
    '',
    `replace ${sdkModulePath} ${sdkVersion} => ${JSON.stringify(sdkPath)}`,
    '',
  ].join('\n');
