import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import {
  buildModel,
  typeScriptWriter,
  writeFiles,
} from '../test-support/sdk-pipeline.spec-support.js';

/** The repository root, whose installation is the check toolchain (ruling G42, OD-28). */
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/**
 * Finds a package in the check toolchain the way core's `CheckCommandRunnerService` does: in the
 * `node_modules` directories above the repository root's `package.json`.
 */
const toolchainRequire = createRequire(join(repositoryRoot, 'package.json'));

/** What a check step printed, and how it exited. */
interface ICheckOutcome {
  /** The step's output; empty on a successful lint. */
  output: string;
  /** The step's exit status. */
  status: number | null;
}

/** Where one check runs: the SDK's tree and the directory of its check-only configs. */
interface ICheckDirectories {
  /** The written SDK. */
  sdkPath: string;
  /** The check configs, where the steps run. */
  configDirectory: string;
}

/**
 * A test of the webhook SDK's own, run by the check's Jest config: it loads the client, so the
 * resource file's `standardwebhooks` import, and builds a verifier from a `whsec_` key.
 */
const webhookUnwrapTest: IOutputFile = {
  path: 'tests/webhook-unwrap.test.ts',
  content: [
    "import { Acme } from '../src/client';",
    '',
    "test('the webhook methods load standardwebhooks', () => {",
    "  const client = new Acme({ webhookSecret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw' });",
    '  expect(client.webhooks.unsafeUnwrap(\'{"type":"card.created"}\')).toEqual({ type: \'card.created\' });',
    "  expect(() => client.webhooks.unwrap('{}', { headers: {} })).toThrow('Missing required headers');",
    '});',
    '',
  ].join('\n'),
};

/**
 * A scratch directory outside the repository, so nothing resolves from the workspace's packages.
 * Canonical, as Jest makes its `rootDir` (`realpathSync.native`): a Windows temp directory may be an
 * 8.3 short path (`RUNNER~1`) or on a substituted drive, and Jest finds no test at a
 * `--runTestsByPath` path in another form than its own.
 */
const temporaryDirectory = realpathSync.native(
  mkdtempSync(join(tmpdir(), 'stainlex-dependency-check-')),
);

/** An unauthenticated realtime API: one HTTP route, and a websocket method with both classes. */
const realtimeSpecYaml = [
  'openapi: 3.1.0',
  'info: { title: Realtime API, version: 1.0.0 }',
  'paths:',
  '  /health:',
  '    get:',
  "      responses: { '200': { description: OK } }",
  'components:',
  '  schemas:',
  '    ClientEvent:',
  '      oneOf: [{ $ref: "#/components/schemas/Ping" }]',
  '      discriminator: { propertyName: type }',
  '    ServerEvent:',
  '      oneOf: [{ $ref: "#/components/schemas/Pong" }]',
  '      discriminator: { propertyName: type }',
  '    Ping: { type: object, required: [type], properties: { type: { const: ping } } }',
  '    Pong: { type: object, required: [type], properties: { type: { const: pong } } }',
  '',
].join('\n');

const realtimeConfigYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  '  typescript: { package_name: acme }',
  'resources:',
  '  $client:',
  '    methods:',
  '      health: get /health',
  '  realtime:',
  '    methods:',
  '      connect: { type: websocket, path: /realtime, client_event_schema_uri: ClientEvent, server_event_schema_uri: ServerEvent }',
  '',
].join('\n');

/** A 3.1 API with one HTTP route and one webhook, `card.created`. */
const webhooksSpecYaml = [
  'openapi: 3.1.0',
  'info: { title: Acme API, version: 1.0.0 }',
  'paths:',
  '  /health:',
  '    get:',
  "      responses: { '200': { description: OK } }",
  'webhooks:',
  '  cardCreated:',
  '    post:',
  "      requestBody: { content: { application/json: { schema: { $ref: '#/components/schemas/CardCreatedEvent' } } } }",
  "      responses: { '200': { description: OK } }",
  'components:',
  '  schemas:',
  '    CardCreatedEvent: { type: object, required: [type], properties: { type: { const: card.created } } }',
  '',
].join('\n');

/** A config whose `webhooks` resource has a verified and an unverified webhook-unwrap method. */
const webhooksConfigYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'client_settings:',
  '  opts:',
  '    webhook_secret: { type: string, nullable: true, read_env: ACME_WEBHOOK_SECRET }',
  'targets:',
  '  typescript: { package_name: acme }',
  'resources:',
  '  $client:',
  '    methods:',
  '      health: get /health',
  '  webhooks:',
  '    methods:',
  '      unwrap: { type: webhook_unwrap, discriminator: type, webhook_key_opt: webhook_secret }',
  '      unsafe_unwrap: { type: webhook_unwrap, discriminator: type, webhook_key_opt: null }',
  '',
].join('\n');

/**
 * Resolves a package in the check toolchain, as `CheckCommandRunnerService.resolveInstalledPath`
 * does.
 *
 * @param packageName - the package.
 * @returns its directory.
 */
function resolveToolchainPackage(packageName: string): string {
  const found = (toolchainRequire.resolve.paths(packageName) ?? [])
    .map((directory) => join(directory, packageName))
    .find((candidate) => existsSync(candidate));
  if (found === undefined) {
    throw new Error(`${packageName} is not installed with stainlex`);
  }
  return found;
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Writes an SDK and its check configs outside the repository.
 *
 * @param model - the SDK model.
 * @param extraFiles - files added to the SDK's tree, such as a test of its own.
 * @returns the SDK directory and the config directory the check steps run in.
 */
async function prepareCheck(
  model: ISdkModel,
  extraFiles: readonly IOutputFile[] = [],
): Promise<ICheckDirectories> {
  const sdkPath = mkdtempSync(join(temporaryDirectory, 'sdk-'));
  const configDirectory = mkdtempSync(join(temporaryDirectory, 'check-'));
  const sdkFiles = await typeScriptWriter.write(model, {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
  writeFiles(sdkPath, [...sdkFiles, ...extraFiles]);
  writeFiles(
    configDirectory,
    typeScriptWriter.buildCheckConfigFiles(model, {
      sdkPath,
      configDirectory,
      resolvePackageDirectory: resolveToolchainPackage,
      resolveDependencyOutputPath: (target) => join(tmpdir(), target),
    }),
  );
  return { sdkPath, configDirectory };
}

/**
 * Writes a `node -e` script that runs a script without the `NODE_PATH` this test's own launcher
 * set. A pnpm or npx launcher points `NODE_PATH` at the store's hoisted packages, which would let
 * the SDK resolve its dependencies without the check configs; `stainlex build` cannot rely on it.
 * The variable is dropped before the script loads, so its module resolver never sees it. Jest
 * runs in band: a worker forked from a `node -e` process would re-run the script.
 *
 * @param scriptPath - the script, such as Jest's bin.
 * @returns the code for `node -e`, which passes its own arguments on to the script.
 */
function withoutLauncherNodePath(scriptPath: string): string {
  const script = JSON.stringify(scriptPath);
  return `delete process.env.NODE_PATH; process.argv.splice(1, 0, ${script}); require(${script});`;
}

/**
 * Runs one of the toolchain's commands from the check's config directory, as core does.
 *
 * @param configDirectory - where the check configs are.
 * @param args - the script to run and its arguments.
 * @returns what it printed and how it exited.
 */
function runCheckStep(configDirectory: string, args: readonly string[]): ICheckOutcome {
  const run = spawnSync(process.execPath, args, { cwd: configDirectory, encoding: 'utf8' });
  return { output: `${run.stdout}${run.stderr}`, status: run.status };
}

/**
 * Runs the check's lint step, `tsc --noEmit -p tsconfig.json`, on a freshly written SDK.
 *
 * @param model - the SDK model.
 * @returns tsc's output and exit status.
 */
async function runLintStep(model: ISdkModel): Promise<ICheckOutcome> {
  const { configDirectory } = await prepareCheck(model);
  return runCheckStep(configDirectory, [
    join(resolveToolchainPackage('typescript'), 'bin/tsc'),
    '--noEmit',
    '-p',
    'tsconfig.json',
  ]);
}

describe("an SDK's third-party dependencies and stainlex build's check step (OD-28)", () => {
  it('a websocket SDK passes the build check: its lint step type-checks with the toolchain', async () => {
    const lint = await runLintStep(
      await buildModel(temporaryDirectory, realtimeSpecYaml, realtimeConfigYaml),
    );

    expect(lint.output).toBe('');
    expect(lint.status).toBe(0);
  });

  it('a webhook SDK passes the build check: standardwebhooks resolves from the toolchain (F17)', async () => {
    const lint = await runLintStep(
      await buildModel(temporaryDirectory, webhooksSpecYaml, webhooksConfigYaml),
    );

    expect(lint.output).toBe('');
    expect(lint.status).toBe(0);
  });

  it("a webhook SDK's test step loads standardwebhooks and its dependencies through the check Jest config", async () => {
    const { sdkPath, configDirectory } = await prepareCheck(
      await buildModel(temporaryDirectory, webhooksSpecYaml, webhooksConfigYaml),
      [webhookUnwrapTest],
    );

    const jest = runCheckStep(configDirectory, [
      '-e',
      withoutLauncherNodePath(join(resolveToolchainPackage('jest'), 'bin/jest.js')),
      '--',
      '--ci',
      '--runInBand',
      '--runTestsByPath',
      join(sdkPath, webhookUnwrapTest.path),
    ]);

    expect(jest.output).toContain('1 passed');
    expect(jest.status).toBe(0);
  });
});
