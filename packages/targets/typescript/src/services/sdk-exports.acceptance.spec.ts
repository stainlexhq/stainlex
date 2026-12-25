import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  buildModel,
  typeScriptWriter,
  writeFiles,
} from '../test-support/sdk-pipeline.spec-support.js';

/** The repository root, whose installation stands in for a generated SDK's own `node_modules`. */
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The conformance fixtures, whose `pagination` and `websocket` SDKs these tests build. */
const fixturesDirectory = join(repositoryRoot, 'packages/conformance/fixtures');

/** A scratch directory outside the repository, so nothing resolves from the workspace's packages. */
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-sdk-exports-'));

/**
 * The directory links these tests made. Each is removed before the scratch directory, so deleting
 * it never reaches through a link into the repository's installation.
 */
const links: string[] = [];

/** What a command printed, and how it exited. */
interface ICommandOutcome {
  /** Its standard output and error, together. */
  output: string;
  /** Its exit status. */
  status: number | null;
}

/** A generated SDK, written and built. */
interface IBuiltSdk {
  /** The SDK's directory. */
  sdkPath: string;
  /** Its npm package name. */
  packageName: string;
  /** How `bash scripts/build-all` ended. */
  build: ICommandOutcome;
}

/** The module system a consumer compiles under. */
interface IConsumerModuleOptions {
  /** `nodenext` or `esnext`. */
  module: string;
  /** `nodenext` or `bundler`: both read `exports`, unlike `node`. */
  moduleResolution: string;
}

afterAll(() => {
  for (const link of links) {
    unlinkSync(link);
  }
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Links a directory, as a junction on Windows, which needs no administrator rights.
 *
 * @param target - the directory the link points at.
 * @param path - where the link goes.
 */
function linkDirectory(target: string, path: string): void {
  symlinkSync(target, path, 'junction');
  links.push(path);
}

/**
 * Runs a command and captures it.
 *
 * @param command - the executable.
 * @param args - its arguments.
 * @param cwd - where it runs.
 */
function runCommand(command: string, args: readonly string[], cwd: string): ICommandOutcome {
  const run = spawnSync(command, args, { cwd, encoding: 'utf8' });
  return { output: `${run.stdout}${run.stderr}`, status: run.status };
}

/**
 * Writes a conformance fixture's SDK with its package files, and builds it with its own
 * `scripts/build-all`, the repository's installation linked in as its `node_modules`.
 *
 * @param fixtureName - the fixture's directory under `packages/conformance/fixtures`.
 * @param packageName - the fixture's `targets.typescript.package_name`.
 */
async function buildFixtureSdk(fixtureName: string, packageName: string): Promise<IBuiltSdk> {
  const fixtureDirectory = join(fixturesDirectory, fixtureName);
  const model = await buildModel(
    temporaryDirectory,
    readFileSync(join(fixtureDirectory, 'openapi.yml'), 'utf8'),
    readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8'),
  );
  const sdkFiles = await typeScriptWriter.write(model, {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
  const sdkPath = mkdtempSync(join(temporaryDirectory, 'sdk-'));
  writeFiles(sdkPath, sdkFiles);
  linkDirectory(join(repositoryRoot, 'node_modules'), join(sdkPath, 'node_modules'));
  return { sdkPath, packageName, build: runCommand('bash', ['scripts/build-all'], sdkPath) };
}

/**
 * Makes a consumer project with the built SDK installed in its `node_modules` by a link.
 *
 * @param sdk - the built SDK.
 * @returns the consumer's directory.
 */
function createConsumer(sdk: IBuiltSdk): string {
  const consumerPath = mkdtempSync(join(temporaryDirectory, 'consumer-'));
  mkdirSync(join(consumerPath, 'node_modules'));
  linkDirectory(sdk.sdkPath, join(consumerPath, 'node_modules', sdk.packageName));
  return consumerPath;
}

/**
 * Type-checks consumer files against the built SDK's `dist`, resolved through its `exports` map.
 *
 * @param sdk - the built SDK.
 * @param files - the consumer's files, by name: a `.mts` and a `.cts` file each take one side of
 *   the map under `nodenext`.
 * @param moduleOptions - the module system to compile under.
 * @returns tsc's output and exit status.
 * @remarks `skipLibCheck` is off, so the SDK's declarations are checked too: a `.d.mts` file with
 *   an unresolved relative import fails the compile.
 */
function compileConsumer(
  sdk: IBuiltSdk,
  files: Readonly<Record<string, string>>,
  moduleOptions: IConsumerModuleOptions,
): ICommandOutcome {
  const consumerPath = createConsumer(sdk);
  const tsconfig = {
    compilerOptions: {
      ...moduleOptions,
      target: 'es2020',
      lib: ['es2020'],
      strict: true,
      noEmit: true,
      skipLibCheck: false,
      typeRoots: [join(repositoryRoot, 'node_modules/@types')],
      types: ['node'],
    },
    files: Object.keys(files),
  };
  writeFiles(consumerPath, [
    ...Object.entries(files).map(([path, content]) => ({ path, content })),
    { path: 'tsconfig.json', content: JSON.stringify(tsconfig) },
  ]);
  return runCommand(
    process.execPath,
    [join(repositoryRoot, 'node_modules/typescript/bin/tsc'), '-p', consumerPath],
    consumerPath,
  );
}

/** The pagination consumer: the package root, then the page classes from `<pkg>/pagination`. */
const paginationConsumer = [
  "import * as sdk from 'conformance-pagination';",
  "import { AbstractPage, CursorIDPage, PagePromise } from 'conformance-pagination/pagination';",
  '',
  'type CardPage = CursorIDPage<{ id: string }>;',
  'export const isCardPage = (value: unknown): value is CardPage => value instanceof CursorIDPage;',
  'export const exported = [sdk, AbstractPage, PagePromise];',
  '',
].join('\n');

/** The websocket consumer: both classes, from the resource's `ws` and `websocket` subpaths. */
const webSocketConsumer = [
  "import { RealtimeWS } from 'conformance-websocket/resources/realtime/ws';",
  "import { RealtimeWebSocket } from 'conformance-websocket/resources/realtime/websocket';",
  '',
  'export const exported = [RealtimeWS, RealtimeWebSocket];',
  '',
].join('\n');

describe('a generated SDK resolves through its exports map (F21 acceptance 2, TS-5)', () => {
  let paginationSdk: IBuiltSdk;

  beforeAll(async () => {
    paginationSdk = await buildFixtureSdk('pagination', 'conformance-pagination');
  });

  it('the pagination SDK builds as CommonJS and ES modules with scripts/build-all', () => {
    expect(paginationSdk.build.output).toContain(
      '==> Loading the package by require and by import',
    );
    expect(paginationSdk.build.status, paginationSdk.build.output).toBe(0);
  });

  it('a consumer importing <pkg>/pagination compiles under bundler and nodenext (T43-b)', () => {
    const sdk = paginationSdk;

    const bundler = compileConsumer(
      sdk,
      { 'consumer.ts': paginationConsumer },
      { module: 'esnext', moduleResolution: 'bundler' },
    );
    const nodeNext = compileConsumer(
      sdk,
      { 'consumer.mts': paginationConsumer, 'consumer.cts': paginationConsumer },
      { module: 'nodenext', moduleResolution: 'nodenext' },
    );

    expect(bundler.output).toBe('');
    expect(bundler.status).toBe(0);
    expect(nodeNext.output).toBe('');
    expect(nodeNext.status).toBe(0);
  });

  it('<pkg>/pagination loads by require and by import from a consumer', () => {
    const consumerPath = createConsumer(paginationSdk);
    const check = "if (typeof m.CursorIDPage !== 'function') process.exit(2);";

    const required = runCommand(
      process.execPath,
      ['-e', `const m = require('conformance-pagination/pagination'); ${check}`],
      consumerPath,
    );
    const imported = runCommand(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const m = await import('conformance-pagination/pagination'); ${check}`,
      ],
      consumerPath,
    );

    expect(required).toEqual({ output: '', status: 0 });
    expect(imported).toEqual({ output: '', status: 0 });
  });

  it("AN's root re-export subpaths load by require and by import, and Acme.Cards is the Cards class (M2c task 118, AN-M2c 11 and 13)", () => {
    const consumerPath = createConsumer(paginationSdk);
    const subpaths = ['error', 'resource', 'resources', 'api-promise', 'streaming', 'uploads', ''];
    const check = [
      'const [e, r, rs, a, s, u, root] = mods;',
      "const isLoaded = [e.APIError, r.APIResource, rs.Cards, a.APIPromise, s.Stream, u.toFile].every((value) => typeof value === 'function');",
      'if (!isLoaded) process.exit(2);',
      'if (root.Acme.Cards !== rs.Cards) process.exit(3);',
    ].join(' ');
    const specifiers = subpaths.map((subpath) =>
      subpath === '' ? 'conformance-pagination' : `conformance-pagination/${subpath}`,
    );

    const required = runCommand(
      process.execPath,
      [
        '-e',
        `const mods = ${JSON.stringify(specifiers)}.map((specifier) => require(specifier)); ${check}`,
      ],
      consumerPath,
    );
    const imported = runCommand(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const mods = await Promise.all(${JSON.stringify(specifiers)}.map((specifier) => import(specifier))); ${check}`,
      ],
      consumerPath,
    );

    expect(required).toEqual({ output: '', status: 0 });
    expect(imported).toEqual({ output: '', status: 0 });
  });

  it("a webhook SDK's ES modules load standardwebhooks: scripts/build-all requires and imports it (F17)", async () => {
    const sdk = await buildFixtureSdk('webhooks', 'conformance-webhooks');

    expect(sdk.build.status, sdk.build.output).toBe(0);
  });

  it("a websocket SDK's resources/<resource>/ws and websocket subpaths compile under nodenext (MB-8)", async () => {
    const sdk = await buildFixtureSdk('websocket', 'conformance-websocket');
    expect(sdk.build.status, sdk.build.output).toBe(0);

    const nodeNext = compileConsumer(
      sdk,
      { 'consumer.mts': webSocketConsumer, 'consumer.cts': webSocketConsumer },
      { module: 'nodenext', moduleResolution: 'nodenext' },
    );

    expect(nodeNext.output).toBe('');
    expect(nodeNext.status).toBe(0);
  });
});
