import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { type IChildProcessOutcome } from '@stainlex/core';

import { denoPins, type IMonitorRunReport } from '../../packages/monitor/src/index.js';
import {
  createScriptedServer,
  ScriptedAction,
  type IScriptedRoute,
  type IScriptedServerHandle,
} from '../../packages/monitor/src/test-support/monitor.spec-support.js';
import { planReleaseInstallSeed } from '../../tools/seed-release-install.mjs';
import { isLoopbackHost } from '../support/egress-sentinel.mts';
import { notFoundReply, startRegistryServer } from '../support/registry-fake-server.mts';
import type { IEgressAttempt, IEgressSentinel } from '../support/interfaces/i-egress-sentinel.js';
import type { IRegistryReply } from '../support/interfaces/i-registry-fakes.js';
import { repositoryRoot } from './e2e-support.js';
import type { IDenoMirror, IInstalledCli } from './interfaces/i-release-tarball.js';
import { runInstalledCli } from './release-tarball-support.js';

/**
 * What the monitor half of the release tarball suite (release 0.1, R3, task 1123) shares: the loopback mirror
 * `stainlex monitor setup` downloads Deno and the script libraries from, the Runscope buckets imported and run
 * against their scripted servers, and the URLs a run prints.
 *
 * The mirror serves only what `pnpm seed:release-install` kept: the pinned Deno zips under `.cache/deno-archive/`,
 * and the packuments (reduced to the locked version) and tarballs of every package of the pinned Deno lock under
 * `.cache/deno-registry/`, both served byte for byte as kept. Nothing leaves the machine: the zip comes through
 * `STAINLEX_DENO_RELEASE_URL` and the libraries through `NPM_CONFIG_REGISTRY`, both at the mirror.
 */

/** A signed redirect's query, as GitHub's release download adds one; `monitor setup` must never print it. */
export const signedQuery = 'X-Amz-Signature=release-tarball-signature';

/** The value every `{{env.NAME}}` an imported check reads is given: the scripted servers check no credential. */
const checkVariableValue = 'release-tarball-value';

/** The options of every `monitor run` here: no Slack post, no HTML report beside the checks. */
const runFlags: readonly string[] = ['--no-notify', '--no-report-file'];

/** The Runscope fixtures, one directory per bucket. */
const runscopeFixtures = join(repositoryRoot, 'test/fixtures/runscope');

/** The SDK-model fixture `monitor generate` reads. */
const cardsFixture = join(repositoryRoot, 'test/fixtures/monitor/cards');

/** The global options naming the cards fixture's config and spec, for `monitor generate` and `run`. */
export const cardsSourceArguments: readonly string[] = [
  '--config',
  join(cardsFixture, 'stainlex.yml'),
  '--spec',
  join(cardsFixture, 'openapi.yml'),
];

/** The host the egress control asks for: `.invalid` never resolves, and the sentinel refuses it first. */
const egressControlHost = 'egress-control.invalid';

/**
 * Builds the variables that route an installed CLI's requests, and those of the Deno children that inherit its
 * environment (`deno cache`), through the egress sentinel's refusing proxy, loopback excepted. Node's `fetch` honours
 * them only with `NODE_USE_ENV_PROXY=1`.
 *
 * @param sentinel - the started sentinel.
 * @returns the variables, to merge into every run of the installed CLI.
 * @remarks The script sandbox starts Deno with an isolated environment (`DENO_DIR` and its own flags), so a script's
 *   Deno gets no proxy: a request a script made beyond loopback would go unseen here. The scripts these cases run make
 *   none, and the sandbox's `--allow-net` names only the check's hosts.
 */
export function toWatchedEnvironment(sentinel: IEgressSentinel): Readonly<Record<string, string>> {
  return { ...sentinel.environment, NODE_USE_ENV_PROXY: '1' };
}

/**
 * Proves the sentinel sees what the installed CLI requests: `monitor setup` against a release URL beyond loopback is
 * refused by the proxy, which records it. The attempts are then cleared, so the suite starts from none.
 *
 * @param installed - the installed CLI.
 * @param sentinel - the started sentinel.
 * @returns what the sentinel recorded for the control.
 */
export async function runEgressControl(
  installed: IInstalledCli,
  sentinel: IEgressSentinel,
): Promise<readonly IEgressAttempt[]> {
  await runInstalledCli(installed, installed.scratchDirectory, ['monitor', 'setup'], {
    ...toWatchedEnvironment(sentinel),
    STAINLEX_CACHE_DIR: join(installed.scratchDirectory, 'egress-control-cache'),
    STAINLEX_DENO_RELEASE_URL: `https://${egressControlHost}/deno`,
  });
  const attempts = [...sentinel.attempts];
  sentinel.clear();
  return attempts;
}

/** The attempt the egress control must leave: the CLI's `CONNECT` for the control host, refused by the proxy. */
export const egressControlAttempt: IEgressAttempt = {
  source: 'proxy',
  target: `${egressControlHost}:443`,
};

/** The route the check generated from the cards fixture calls, `cards.list`, answered with an empty list. */
export const cardsListRoute: IScriptedRoute = {
  method: 'GET',
  path: '/cards',
  responses: [{ action: ScriptedAction.respond, status: 200, body: [] }],
};

/**
 * Answers the release side of the mirror: `/release/<asset>` redirects on the same host to `/signed/<asset>` with
 * {@link signedQuery}, which serves the kept zip; `/tampered/<asset>` serves the zip with its last byte changed.
 *
 * @param archiveDirectory - `.cache/deno-archive/`.
 * @param origin - the mirror's origin, for the redirect's absolute `Location`.
 * @param target - the request target.
 * @returns the reply; `404` for any other target or an asset the seed did not keep.
 */
function answerRelease(archiveDirectory: string, origin: string, target: string): IRegistryReply {
  const [, route = '', asset = ''] =
    /^\/(release|signed|tampered)\/([\w.-]+\.zip)(\?.*)?$/u.exec(target) ?? [];
  const path = join(archiveDirectory, asset);
  if (asset === '' || !existsSync(path)) {
    return notFoundReply;
  }
  if (route === 'release') {
    return {
      status: 302,
      contentType: 'text/plain',
      body: '',
      location: `${origin}/signed/${asset}?${signedQuery}`,
    };
  }
  const archive = readFileSync(path);
  if (route === 'tampered') {
    archive.writeUInt8(archive.readUInt8(archive.length - 1) ^ 0xff, archive.length - 1);
  }
  return { status: 200, contentType: 'application/zip', body: archive };
}

/**
 * Answers the registry side of the mirror: `/<name>` serves the kept packument and `/<name>/-/<file>.tgz` the kept
 * tarball, each as kept.
 *
 * @param registryDirectory - `.cache/deno-registry/`.
 * @param target - the request target.
 * @returns the reply; `404` for anything the seed did not keep.
 */
function answerRegistry(registryDirectory: string, target: string): IRegistryReply {
  const path = decodeURIComponent(new URL(target, 'http://mirror.invalid').pathname).slice(1);
  const isTarball = path.includes('/-/');
  const file = isTarball
    ? join(registryDirectory, path)
    : join(registryDirectory, path, 'packument.json');
  if (path === '' || path.includes('..') || !existsSync(file)) {
    return notFoundReply;
  }
  return isTarball
    ? { status: 200, contentType: 'application/octet-stream', body: readFileSync(file) }
    : { status: 200, contentType: 'application/json', body: readFileSync(file) };
}

/**
 * Starts the loopback mirror of the Deno release and the npm registry, from the release-install seed.
 *
 * @returns the two servers; stop both after the suite.
 */
export async function startDenoMirror(): Promise<IDenoMirror> {
  const plan = planReleaseInstallSeed(repositoryRoot);
  let releaseOrigin = '';
  const release = await startRegistryServer((_method, target) =>
    answerRelease(plan.denoArchiveDirectory, releaseOrigin, target),
  );
  releaseOrigin = release.origin;
  const registry = await startRegistryServer((_method, target) =>
    answerRegistry(plan.denoRegistryDirectory, target),
  );
  return { release, registry };
}

/**
 * Builds the variables `monitor setup` and the commands after it read: the cache it fills, and the mirror.
 *
 * @param mirror - the started mirror.
 * @param cacheDirectory - the `STAINLEX_CACHE_DIR` this run sets Deno up in, its `DENO_DIR` included.
 * @param releaseRoute - `release` for the true zips, `tampered` for the altered ones.
 * @returns the variables.
 */
export function toSetupEnvironment(
  mirror: IDenoMirror,
  cacheDirectory: string,
  releaseRoute: 'release' | 'tampered',
): Readonly<Record<string, string>> {
  return {
    STAINLEX_CACHE_DIR: cacheDirectory,
    STAINLEX_DENO_RELEASE_URL: `${mirror.release.origin}/${releaseRoute}`,
    NPM_CONFIG_REGISTRY: `${mirror.registry.origin}/`,
  };
}

/**
 * Names the pinned Deno zip of a platform.
 *
 * @param platformName - `<platform>-<arch>`, such as `linux-x64`.
 * @returns the asset's file name.
 * @throws Error when the pins hold no zip for it.
 */
export function resolveDenoAsset(platformName: string): string {
  const pinned = denoPins.platforms.find(
    ({ platform, arch }) => `${platform}-${arch}` === platformName,
  );
  if (pinned === undefined) {
    throw new Error(`The Deno pins hold no zip for ${platformName}.`);
  }
  return pinned.asset;
}

/**
 * Lists every URL a full setup of this machine must announce: the zip and its signed redirect target with the query
 * stripped, then the packument of each library and the tarball of every package of the pinned lock.
 *
 * @param mirror - the started mirror.
 * @returns the URLs, sorted.
 */
export function listHostSetupUrls(mirror: IDenoMirror): readonly string[] {
  const asset = resolveDenoAsset(`${process.platform}-${process.arch}`);
  const { registryPackages } = planReleaseInstallSeed(repositoryRoot);
  const libraries = Object.keys(denoPins.lock.specifiers).map((specifier) =>
    specifier.replace(/^npm:/u, '').replace(/@[^@]*$/u, ''),
  );
  return [
    `${mirror.release.origin}/release/${asset}`,
    `${mirror.release.origin}/signed/${asset}`,
    ...libraries.map((name) => `${mirror.registry.origin}/${name}`),
    ...registryPackages.map(
      ({ tarballUrl }) => `${mirror.registry.origin}${new URL(tarballUrl).pathname}`,
    ),
  ].sort();
}

/**
 * Reads the URLs a `monitor setup` run announced, in order.
 *
 * @param output - what the run printed.
 * @returns each `fetching <url>` line's URL.
 */
export function listAnnouncedUrls(output: string): readonly string[] {
  return [...output.matchAll(/^fetching (\S+)$/gmu)].map(([, url = '']) => url);
}

/**
 * Lists every URL in a run's output.
 *
 * @param texts - what the runs printed.
 * @returns each `http://` or `https://` URL, as printed.
 */
export function listPrintedUrls(texts: readonly string[]): readonly string[] {
  return texts.flatMap((text) =>
    [...text.matchAll(/https?:\/\/[^\s"'`)<>]+/gu)].map(([url]) => url),
  );
}

/**
 * Picks the URLs whose host is not on the loopback interface.
 *
 * @param urls - the printed URLs.
 * @returns those that name another host, or that do not parse.
 */
export function listNonLoopbackUrls(urls: readonly string[]): readonly string[] {
  return urls.filter((url) => !URL.canParse(url) || !isLoopbackHost(new URL(url).hostname));
}

/**
 * Starts a scripted server answering a Runscope bucket's `scripted-server.json`.
 *
 * @param bucket - the bucket, such as `auth-chain-bucket`.
 * @param extraRoutes - more routes, for checks the bucket does not hold.
 * @returns the started server; stop it after the case.
 */
export function startBucketServer(
  bucket: string,
  extraRoutes: readonly IScriptedRoute[] = [],
): Promise<IScriptedServerHandle> {
  const routes = JSON.parse(
    readFileSync(join(runscopeFixtures, bucket, 'scripted-server.json'), 'utf8'),
  ) as IScriptedRoute[];
  return createScriptedServer().start([...routes, ...extraRoutes]);
}

/**
 * Imports a Runscope bucket's export with the installed CLI, as a user passes it, then points every environment of
 * the written `environments.yml` at a scripted server.
 *
 * @param installed - the installed CLI.
 * @param bucket - the bucket, such as `auth-chain-bucket`.
 * @param checkDirectory - the absent directory the checks are written to.
 * @param baseUrl - the scripted server's origin.
 * @returns how the import ended.
 */
export async function importBucket(
  installed: IInstalledCli,
  bucket: string,
  checkDirectory: string,
  baseUrl: string,
): Promise<IChildProcessOutcome> {
  const exportDirectory = join(runscopeFixtures, bucket);
  const environments = readdirSync(join(exportDirectory, 'environments'))
    .sort()
    .map((file) => join(exportDirectory, 'environments', file));
  const run = await runInstalledCli(installed, installed.scratchDirectory, [
    'monitor',
    'import',
    'runscope',
    join(exportDirectory, 'tests.json'),
    ...environments,
    '--out',
    checkDirectory,
  ]);
  const environmentsPath = join(checkDirectory, 'environments.yml');
  if (existsSync(environmentsPath)) {
    const text = readFileSync(environmentsPath, 'utf8');
    writeFileSync(environmentsPath, text.replace(/^(\s+baseUrl: ).*$/gmu, `$1${baseUrl}`));
  }
  return run;
}

/**
 * Gives every `{{env.NAME}}` the checks of a directory read a value, as a user exports their secrets.
 *
 * @param checkDirectory - the check files.
 * @returns one variable per name.
 */
export function provideCheckVariables(checkDirectory: string): Readonly<Record<string, string>> {
  const texts = readdirSync(checkDirectory)
    .filter((file) => file.endsWith('.yml'))
    .map((file) => readFileSync(join(checkDirectory, file), 'utf8'));
  const names = texts.flatMap((text) =>
    [...text.matchAll(/\{\{env\.(\w+)\}\}/gu)].map(([, name = '']) => name),
  );
  return Object.fromEntries(names.map((name) => [name, checkVariableValue]));
}

/**
 * Builds the command line of `monitor run --format json` over a check directory, its state beside it.
 *
 * @param checkDirectory - the check files.
 * @param globalArgs - the global options, before `monitor`, such as `--config` and `--spec`.
 * @returns the command line after `stainlex`; options of `monitor run` may follow it.
 */
export function toMonitorRunArguments(
  checkDirectory: string,
  globalArgs: readonly string[],
): readonly string[] {
  return [
    '--format',
    'json',
    ...globalArgs,
    'monitor',
    'run',
    '--dir',
    checkDirectory,
    '--state',
    `${checkDirectory}.state.json`,
    ...runFlags,
  ];
}

/**
 * Reads each check's outcome from a `monitor run --format json` report.
 *
 * @param stdout - the run's stdout, one JSON report.
 * @returns `<name> <status>` per check, in the report's order.
 */
export function listCheckOutcomes(stdout: string): readonly string[] {
  const report = JSON.parse(stdout) as IMonitorRunReport;
  return report.checks.map(({ name, status }) => `${name} ${status}`);
}

/**
 * Writes the `environments.yml` a generated check runs under: `production`, the cards fixture's environment, at a
 * scripted server.
 *
 * @param checkDirectory - the generated checks.
 * @param baseUrl - the scripted server's origin.
 */
export function writeProductionEnvironment(checkDirectory: string, baseUrl: string): void {
  writeFileSync(
    join(checkDirectory, 'environments.yml'),
    ['environments:', '  production:', `    baseUrl: ${baseUrl}`, ''].join('\n'),
  );
}
