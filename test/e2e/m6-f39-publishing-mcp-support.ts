import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EnvService } from '@stainlex/core';
import type { IChildProcessOutcome } from '@stainlex/writer-kit';

import { buildNpmPublishScript } from '../../packages/release/src/constants/npm-publish.constant.js';
import { createScratchSdk } from '../../packages/release/src/services/npm-registry-stubs.spec-support.js';
import { findNpmCli } from '../../tools/lib/npm-cli.mjs';
import type { IFakeNpmRegistry } from '../support/interfaces/i-registry-fakes.js';
import { repositoryRoot, runTool } from './e2e-support.js';
import type { IMcpRelease } from './interfaces/i-mcp-release.js';

/** The version every release of the suite publishes. */
const releaseVersion = '1.1.0';

/** A path as bash reaches it: forward slashes, so a Windows path survives a shell script. */
const toPosix = (path: string): string => path.replaceAll('\\', '/');

/**
 * The npm the script publishes with, which it installs beside the SDK: the machine's own, or the one
 * `STAINLEX_PUBLISH_NPM_CLI` names, such as the `npm-cli.js` of the version the script pins.
 */
const publishNpmCli =
  new EnvService().resolveProcessEnvironment().STAINLEX_PUBLISH_NPM_CLI ?? findNpmCli();

/** Writes a JSON file, creating its directory. */
function writeJson(directory: string, name: string, content: object): void {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, name), JSON.stringify(content));
}

/**
 * Writes a built SDK with an MCP server, and stages the server with the generated `stage-package.cjs`.
 *
 * @param releasePath - where to write it.
 * @param release - the names, the `publishConfig`s and the SDK's root `.npmrc`.
 * @returns `releasePath`.
 */
export function stageMcpRelease(releasePath: string, release: IMcpRelease): string {
  const serverPath = join(releasePath, 'packages/mcp-server');
  writeJson(releasePath, 'package.json', {
    name: release.sdkName,
    version: releaseVersion,
    files: ['dist'],
    publishConfig: release.sdkPublishConfig,
  });
  writeFileSync(join(releasePath, '.npmrc'), release.npmrc);
  writeJson(serverPath, 'package.json', {
    name: release.serverName,
    version: '0.1.0-alpha.1',
    private: true,
    main: 'dist/index.js',
    files: ['dist'],
    dependencies: { [release.sdkName]: 'link:../..' },
    publishConfig: release.serverPublishConfig,
  });
  writeJson(serverPath, 'manifest.json', { version: '0.1.0-alpha.1' });
  mkdirSync(join(serverPath, 'dist'));
  writeFileSync(join(serverPath, 'dist/index.js'), '');
  mkdirSync(join(serverPath, 'scripts'));
  const stagePath = join(serverPath, 'scripts/stage-package.cjs');
  copyFileSync(
    join(
      repositoryRoot,
      'packages/targets/typescript/runtime/mcp-server/scripts/stage-package.cjs',
    ),
    stagePath,
  );
  mkdirSync(join(releasePath, 'bin'));
  writeFileSync(
    join(releasePath, 'bin/publish-npm'),
    buildNpmPublishScript('pnpm run build', true),
  );
  return releasePath;
}

/** The login of a job with an npm token. */
const tokenLogin = "export NPM_TOKEN='fake'";

/** The login of a job for trusted publishing (OIDC). */
export const oidcLogin = "export ACTIONS_ID_TOKEN_REQUEST_TOKEN='fake'";

/**
 * Publishes a staged release with its own `bin/publish-npm`, as a job with a token does, or one for trusted publishing.
 *
 * @param releasePath - what `stageMcpRelease` wrote.
 * @param defaultRegistry - the origin of the registry npm's user config names, which stands for npmjs.
 * @param login - the line of bash that logs the job in; a token unless given.
 * @returns how the script ended.
 * @remarks
 * Only npm's own files say which registry it talks to. The user config also names a proxy that no one listens on, so
 * a request to a host that is not this machine fails.
 */
export async function publishMcpRelease(
  releasePath: string,
  defaultRegistry: string,
  login = tokenLogin,
): Promise<IChildProcessOutcome> {
  const scratch = createScratchSdk('', releaseVersion);
  try {
    const sdkPath = join(scratch, 'sdk');
    rmSync(sdkPath, { recursive: true });
    cpSync(releasePath, sdkPath, { recursive: true });
    const userConfig = join(scratch, 'home/.npmrc');
    writeFileSync(
      userConfig,
      [
        `registry=${defaultRegistry}/`,
        `${defaultRegistry.replace('http:', '')}/:_authToken=home`,
        'proxy=http://127.0.0.1:9',
        'https-proxy=http://127.0.0.1:9',
        'noproxy=127.0.0.1',
        'fetch-retries=0',
        'update-notifier=false',
        `cache=${toPosix(join(scratch, 'npm-cache'))}`,
        '',
      ].join('\n'),
    );
    const toShim = (npmCli: string): string =>
      `exec '${toPosix(process.execPath)}' '${toPosix(npmCli)}' "$@"\n`;
    writeFileSync(
      join(scratch, 'publish-npm-shim'),
      `#!/usr/bin/env bash\n${toShim(publishNpmCli)}`,
    );
    writeFileSync(
      join(scratch, 'stubs/npm'),
      `#!/usr/bin/env bash
if [[ "$1" == "install" ]]; then
  mkdir -p "$3/node_modules/.bin"
  cp '${toPosix(join(scratch, 'publish-npm-shim'))}' "$3/node_modules/.bin/npm"
  chmod +x "$3/node_modules/.bin/npm"
  exit 0
fi
${toShim(findNpmCli())}`,
      { mode: 0o755 },
    );
    // The build is done but for the staging, which reads the package.json files as the release left them.
    writeFileSync(
      join(scratch, 'stubs/pnpm'),
      `#!/usr/bin/env bash\nexec '${toPosix(process.execPath)}' packages/mcp-server/scripts/stage-package.cjs\n`,
      { mode: 0o755 },
    );
    const launcherPath = toPosix(join(scratch, 'launch'));
    writeFileSync(
      launcherPath,
      [
        'unset NPM_TOKEN ACTIONS_ID_TOKEN_REQUEST_TOKEN GITHUB_SERVER_URL GITHUB_REPOSITORY GITHUB_ACTIONS',
        login,
        `export HOME='${toPosix(join(scratch, 'home'))}'`,
        `export NPM_CONFIG_USERCONFIG='${toPosix(userConfig)}'`,
        `stubs='${toPosix(join(scratch, 'stubs'))}'`,
        'if command -v cygpath > /dev/null; then stubs="$(cygpath -u "$stubs")"; fi',
        'PATH="$stubs:/usr/bin:/bin" exec bash ./bin/publish-npm',
        '',
      ].join('\n'),
    );
    const outcome = await runTool('bash', [launcherPath], sdkPath);
    if (existsSync(join(sdkPath, 'packages/mcp-server/publish/.npmrc'))) {
      throw new Error('bin/publish-npm left an .npmrc in the folder it publishes.');
    }
    return outcome;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Gives a registry version 1.0.0 of a package, public.
 *
 * @param registry - the fake.
 * @param name - the package name.
 */
export async function seedPackage(registry: IFakeNpmRegistry, name: string): Promise<void> {
  const version = '1.0.0';
  await fetch(`${registry.origin}/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: JSON.stringify({
      name,
      access: 'public',
      versions: { [version]: { name, version } },
      'dist-tags': { latest: version },
    }),
  });
}
