import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { EnvService } from '@stainlex/core';

import { findNpmCli } from '../../tools/lib/npm-cli.mjs';
import { resolvePackageCaches } from '../../tools/seed-mcp-package.mjs';
import { startFakeNpmRegistry } from '../support/fake-npm-registry.mts';
import type { IMcpStdioSession } from '../support/interfaces/i-mcp-stdio-session.ts';
import { offlineInstallEnvironment, runTool } from './e2e-support.js';
import type { IBundleStart, IFakeApi, IPublishedManifest } from './interfaces/i-mcp-package.js';
import { runPublishScriptAgainstFake } from './m6-f39-publishing-support.js';
import { openMcpSession, seededDeno } from './mcp-server-support.js';

/**
 * What the suite of the MCP server's package shares (F31, I-9): the SDK's own scripts run as they are, the server
 * published to a registry on this machine and installed from it, and the bundle unpacked and started as a host does.
 *
 * Everything runs offline, from what `tools/seed-mcp-package.mjs` fetched. A publish names the registry on this machine
 * for both the scope and the default, and reads no user config, so it can reach no other.
 */

/** The variables every script and npm run gets. */
const packageEnvironment: Readonly<Record<string, string>> = {
  ...offlineInstallEnvironment,
  ...resolvePackageCaches(new EnvService().resolveProcessEnvironment()),
  npm_config_audit: 'false',
  npm_config_fund: 'false',
  npm_config_update_notifier: 'false',
};

/** Yarn 1 has no variable for this, and reads the file from any directory above the SDK. */
const yarnOfflineConfig = '--install.offline true\n';

/**
 * How long one request may take. The first start of a server reads thousands of files that were just installed, which
 * took over 30 s on a busy Windows machine, where each is scanned first.
 */
const coldRequestTimeoutMs = 180_000;

/** The API key the suite's servers hold. */
export const testApiKey = 'test-key-0123456789';

/** Calls one method, and says what the API answered. */
export const callOneMethod = `async function run(client) {
  const account = await client.accounts.retrieve('acc_1');
  return { id: account.id, checked: true };
}`;

/**
 * Runs one of the SDK's scripts, as a user does.
 *
 * @param sdkPath - the generated SDK, in a directory of its own.
 * @param script - the script, such as `scripts/bootstrap`.
 * @returns what it printed.
 * @throws Error with its output when it does not exit 0.
 */
export async function runSdkScript(sdkPath: string, script: string): Promise<string> {
  writeFileSync(join(sdkPath, '../.yarnrc'), yarnOfflineConfig);
  const run = await runTool('bash', [script], sdkPath, packageEnvironment);
  if (run.exitCode !== 0) {
    throw new Error(`${script} exited ${String(run.exitCode)}:\n${run.output}`);
  }
  return run.output;
}

/** Runs npm without a user config, so that no token of this machine is ever read. */
async function runNpm(
  args: readonly string[],
  cwd: string,
  environment: Readonly<Record<string, string>>,
): Promise<void> {
  const run = await runTool(process.execPath, [findNpmCli(), ...args], cwd, {
    ...packageEnvironment,
    npm_config_userconfig: join(cwd, 'no-npmrc'),
    ...environment,
  });
  if (run.exitCode !== 0) {
    throw new Error(`npm ${args.join(' ')} exited ${String(run.exitCode)}:\n${run.output}`);
  }
}

/**
 * Publishes the SDK and its server to a registry on this machine with the SDK's own `bin/publish-npm`, and installs the server from it in an empty folder.
 *
 * @param sdkPath - the built SDK.
 * @param projectPath - the folder to install in, which must not exist.
 * @returns the registry's record of the server, from which npm installs, and the installed server's folder.
 */
export async function publishAndInstall(
  sdkPath: string,
  projectPath: string,
): Promise<{ record: IPublishedManifest; installedPath: string }> {
  const registry = await startFakeNpmRegistry();
  const registryOptions = [
    `--registry=${registry.origin}/`,
    `--@acme:registry=${registry.origin}/`,
  ];
  const online = { npm_config_offline: 'false' };
  try {
    mkdirSync(projectPath);
    // The SDK is built already, so the script's own build is a stub, and only what it publishes from is copied.
    const releasePath = `${projectPath}-release`;
    for (const path of [
      'package.json',
      'README.md',
      'bin',
      'dist',
      'packages/mcp-server/package.json',
      'packages/mcp-server/publish',
    ]) {
      cpSync(join(sdkPath, path), join(releasePath, path), { recursive: true });
    }
    mkdirSync(join(releasePath, 'scripts'));
    writeFileSync(join(releasePath, 'scripts/build-all'), 'echo built already\n');
    const { version } = JSON.parse(readFileSync(join(sdkPath, 'package.json'), 'utf8')) as {
      version: string;
    };
    const script = readFileSync(join(sdkPath, 'bin/publish-npm'), 'utf8');
    const publish = await runPublishScriptAgainstFake(script, version, registry, {
      sdkTree: releasePath,
    });
    if (publish.exitCode !== 0) {
      throw new Error(`bin/publish-npm exited ${String(publish.exitCode)}:\n${publish.output}`);
    }
    for (const name of ['@acme/sdk', '@acme/sdk-mcp']) {
      // The install is offline, so what only this registry has goes into npm's cache first.
      await runNpm(['cache', 'add', `${name}@latest`, ...registryOptions], projectPath, online);
    }
    writeFileSync(join(projectPath, 'package.json'), '{ "private": true }\n');
    const scope = `--@acme:registry=${registry.origin}/`;
    await runNpm(['install', scope, '@acme/sdk-mcp'], projectPath, {});
    const versions = registry.readPackument('@acme/sdk-mcp')?.versions ?? {};
    const [record] = Object.values(versions) as unknown as IPublishedManifest[];
    if (record === undefined) {
      throw new Error('The registry has no record of @acme/sdk-mcp.');
    }
    return { record, installedPath: join(projectPath, 'node_modules/@acme/sdk-mcp') };
  } finally {
    await registry.stop();
  }
}

/**
 * Unpacks the bundle that the build packed, and reads how a host starts it for a user who fills in only the API key.
 *
 * @param sdkPath - the built SDK.
 * @param bundlePath - the folder to unpack it in.
 * @returns the command, its arguments and the environment, as mcpb's own code gives them to a host.
 */
export async function unpackBundle(sdkPath: string, bundlePath: string): Promise<IBundleStart> {
  const serverPath = join(sdkPath, 'packages/mcp-server');
  const mcpbPath = join(serverPath, 'node_modules/@anthropic-ai/mcpb/dist');
  const bundles = readdirSync(serverPath).filter((name) => name.endsWith('.mcpb'));
  const [bundle] = bundles;
  if (bundle === undefined || bundles.length > 1) {
    throw new Error(`Expected one bundle in ${serverPath}, not ${String(bundles.length)}.`);
  }
  const unpack = await runTool(
    process.execPath,
    [join(mcpbPath, 'cli/cli.js'), 'unpack', join(serverPath, bundle), bundlePath],
    dirname(bundlePath),
  );
  if (unpack.exitCode !== 0) {
    throw new Error(`mcpb unpack exited ${String(unpack.exitCode)}:\n${unpack.output}`);
  }
  const { getMcpConfigForManifest } = (await import(
    pathToFileURL(join(mcpbPath, 'index.js')).href
  )) as { getMcpConfigForManifest: (options: object) => Promise<IBundleStart | undefined> };
  const start = await getMcpConfigForManifest({
    manifest: JSON.parse(readFileSync(join(bundlePath, 'manifest.json'), 'utf8')) as object,
    extensionPath: bundlePath,
    systemDirs: {},
    userConfig: { ACME_API_KEY: testApiKey },
    pathSeparator: '/',
  });
  if (start === undefined) {
    throw new Error('mcpb says that a required setting is missing.');
  }
  return start;
}

/**
 * Starts an installed server over stdio.
 *
 * @param directory - the folder it runs in, with nothing of the SDK's repository above it.
 * @param entryPoint - the path of its `dist/index.js`.
 * @param env - its environment. The seeded Deno is on its `PATH`.
 * @returns the connected session.
 */
export function openInstalledServer(
  directory: string,
  entryPoint: string,
  env: Readonly<Record<string, string>>,
): Promise<IMcpStdioSession> {
  const environment = { PATH: dirname(seededDeno), ...env };
  return openMcpSession(directory, [entryPoint], environment, coldRequestTimeoutMs);
}

/** Starts an API on this machine that answers every call with one account, and records the calls. */
export async function startFakeApi(): Promise<IFakeApi> {
  const calls: string[] = [];
  const server: Server = createServer((request, response) => {
    calls.push(
      `${request.method ?? ''} ${request.url ?? ''} ${request.headers.authorization ?? ''}`,
    );
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{"id":"acc_1","name":"Jane"}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    calls,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}

/**
 * Finds the files that name a folder of this machine, or link a package to one.
 *
 * @param directory - what was installed or unpacked.
 * @param privatePath - a path that must not be in it.
 * @returns the paths of the files, below the directory.
 */
export function findLocalPaths(directory: string, privatePath: string): string[] {
  const slashed = privatePath.replaceAll('\\', '/');
  const spellings = [privatePath, slashed, privatePath.replaceAll('\\', '\\\\')];
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => {
      const text = readFileSync(path, 'latin1');
      return (
        spellings.some((spelling) => text.includes(spelling)) ||
        (path.endsWith('package.json') && /"(?:file|link):\.{0,2}\//u.test(text))
      );
    });
}
