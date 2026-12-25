/**
 * Test support of the target-cli package (not shipped, not under `src/`): the repository of the
 * `cli-commands` fixture's CLI as a user clones it, its Go SDK in the sibling folder `go-sdk`, and a local Go
 * module proxy the test publishes the two on. It lives outside `src/` because a target's source may not
 * import the core or the tools.
 */
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { ToolchainKind } from '@stainlex/writer-kit';

import { EnvService, ToolchainService } from '../../../core/src/index.js';
import type { ISeedEnvironment } from '../../../../tools/interfaces/seed-plan.interface.ts';
import { planGoSeed, requireGoModuleCache } from '../../../../tools/seed-go-modules.mjs';
import { runGoOffline } from '../../go/test/go-process.js';
import type { ICliModuleIdentity } from '../src/interfaces/i-cli-module-identity.js';
import { buildCliWriteContext } from '../src/test-support/cli-write-context.spec-support.js';
import { type ICliRun, writeCliSources } from './commands-cli.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const moduleZipProgram = fileURLToPath(new URL('module-zip/main.go', import.meta.url));
const environments = new EnvService();
const toolchain = new ToolchainService(environments);
const goProgram = toolchain.resolve(ToolchainKind.go);

/** A CLI's repository, and the proxy its modules come from. */
export interface IUnpublishedCli {
  /** The repository's folder. */
  directory: string;
  /** The names in its `go.mod`. */
  identity: ICliModuleIdentity;
  /** Runs one line of shell from the repository's root, with more variables than a user's, none by default. */
  run(line: string, variables?: ISeedEnvironment): Promise<ICliRun>;
  /** Publishes the Go SDK, at its version and on the branch `main`. */
  publishSdk(): Promise<void>;
  /** Publishes the CLI as its folder is now. */
  publishCli(): Promise<void>;
  /** Deletes both. */
  remove(): void;
}

/** Publishes one module on the proxy, in the layout `go help goproxy` gives. */
async function publishModule(
  proxyDirectory: string,
  folder: string,
  modulePath: string,
  version: string,
): Promise<string> {
  const versions = join(proxyDirectory, modulePath, '@v');
  mkdirSync(versions, { recursive: true });
  const zipPath = join(versions, `${version}.zip`);
  await runGoOffline(proxyDirectory, [
    'run',
    moduleZipProgram,
    folder,
    `${modulePath}@${version}`,
    zipPath,
  ]);
  copyFileSync(join(folder, 'go.mod'), join(versions, `${version}.mod`));
  writeFileSync(join(versions, `${version}.info`), JSON.stringify({ Version: version }));
  writeFileSync(join(versions, 'list'), `${version}\n`);
  return versions;
}

/**
 * Writes the CLI's repository and its Go SDK, neither of them published.
 *
 * @param model - the SDK model.
 * @returns the repository.
 */
export async function cloneUnpublishedCli(model: ISdkModel): Promise<IUnpublishedCli> {
  requireGoModuleCache(repositoryRoot);
  const root = mkdtempSync(join(tmpdir(), 'stainlex-cli-clone-'));
  const sdkDirectory = join(root, 'go-sdk');
  const directory = join(root, 'cli');
  await writeCliSources(model, directory, sdkDirectory);
  const { identity } = buildCliWriteContext(model);
  const proxyDirectory = join(root, 'proxy');
  const binDirectory = join(root, 'bin');
  const { offlineEnv } = planGoSeed(repositoryRoot);
  const environment = environments.resolveChildEnvironment({
    ...offlineEnv,
    // A user's own settings, but for the proxy: its modules, then the seeded ones.
    GOPROXY: `${pathToFileURL(proxyDirectory).href},${String(offlineEnv.GOPROXY)}`,
    GOMODCACHE: join(root, 'modules'),
    GOFLAGS: '-modcacherw',
    GOBIN: binDirectory,
  });
  const path = [binDirectory, dirname(goProgram), environment.PATH ?? environment.Path].join(
    delimiter,
  );

  return {
    directory,
    identity,
    run: (line, variables = {}): Promise<ICliRun> =>
      new Promise((resolve) => {
        const child = execFile(
          toolchain.resolve(ToolchainKind.bash),
          ['-c', line],
          { cwd: directory, encoding: 'utf8', env: { ...environment, PATH: path, ...variables } },
          (error, stdout, stderr) => {
            resolve({ exitCode: Number(error?.code ?? 0), stdout, stderr });
          },
        );
        child.stdin?.end();
      }),
    publishSdk: async (): Promise<void> => {
      const { sdkModulePath, sdkVersion } = identity;
      const sdkVersions = await publishModule(
        proxyDirectory,
        sdkDirectory,
        sdkModulePath,
        sdkVersion,
      );
      copyFileSync(join(sdkVersions, `${sdkVersion}.info`), join(sdkVersions, 'main.info'));
    },
    publishCli: async (): Promise<void> => {
      await publishModule(proxyDirectory, directory, identity.modulePath, `v${identity.version}`);
    },
    remove: (): void => {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
