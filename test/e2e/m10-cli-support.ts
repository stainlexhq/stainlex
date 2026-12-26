import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect } from 'vitest';
import { parseDocument } from 'yaml';

import { GoSurface } from '../../packages/targets/go/src/enums/go-surface.enum.js';
import { resolveSeededCheckEnvironment } from '../../tools/lib/seeded-check-environment.mjs';
import { type ICliRun, repositoryRoot, runJson, runTool, serveMock } from './e2e-support.js';
import type { ICliCall, ICliFixture } from './interfaces/i-cli-fixture.js';

/** How long a build of a Go SDK and its CLI, with both targets' checks, may take on a cold Go cache. */
export const cliBuildTimeoutMs = 900_000;

/** How long one command may take against the mock server. */
const callTimeoutMs = 60_000;

/** Ships the CLI target in a `stainlex` child process, until task 831 ships it for everyone. */
export const shippedCliEnvironment: Readonly<Record<string, string>> = {
  NODE_OPTIONS: `--import=${new URL('../support/ship-cli-target.mjs', import.meta.url).href}`,
};

/** The vendored fixtures' directory. */
const fixturesDirectory = fileURLToPath(new URL('../fixtures/openapi/', import.meta.url));

/** The three specs of task 825. */
export const cliFixtures: readonly ICliFixture[] = [
  {
    name: 'petstore-v3',
    specFileName: 'openapi.json',
    goTarget: { package_name: 'petstore', production_repo: 'petstore/petstore-go' },
    commands: [
      'pets create',
      'pets update',
      'pets retrieve',
      'pets delete',
      'pets update-with-form',
      'pets find-by-status',
      'pets find-by-tags',
      'pets upload-image',
      'store inventory',
      'store:orders create',
      'store:orders retrieve',
      'store:orders delete',
      'users create',
      'users create-with-list',
      'users retrieve',
      'users update',
      'users delete',
      'users login',
      'users logout',
    ],
    credentials: ['--api-key', 'key', '--petstore-auth-value', 'token'],
    calls: [
      { args: ['pets', 'find-by-status', '--status', 'available'] },
      { args: ['pets', 'create', '--name', 'Rex', '--photo-urls', 'https://example.com/rex.png'] },
      { args: ['pets', 'create'], input: '{"name": "Rex", "photoUrls": []}' },
      { args: ['store:orders', 'delete', '--order-id', '7'] },
    ],
    // The Go target refuses a shared model that uses models of a resource: `Pet` uses these two. This is the fix
    // `Model/SharedUsesUnshared` names: "Move Category, Tag to resources.$shared.models."
    adaptConfig: (config): void => {
      for (const [name, reference] of [
        ['category', '#/components/schemas/Category'],
        ['tag', '#/components/schemas/Tag'],
      ] as const) {
        config.deleteIn(['resources', 'pets', 'models', name]);
        config.setIn(['resources', '$shared', 'models', name], reference);
      }
    },
  },
  {
    name: 'spotify',
    specFileName: 'openapi.yml',
    goTarget: { package_name: 'spotify', production_repo: 'spotify/spotify-go' },
    adaptConfig: () => undefined,
    commands: [
      'albums retrieve',
      'albums list',
      'albums:tracks list',
      'artists retrieve',
      'artists list',
      'artists:albums list',
      'me retrieve',
      'me:top-artists list',
      'search query',
      'shows retrieve',
      'tracks retrieve',
      'tracks list',
    ],
    credentials: ['--access-token', 'token'],
    // Its config has no create and no delete.
    calls: [
      { args: ['albums', 'list', '--ids', '382ObEPsp2rxGrnsizN5TX'] },
      { args: ['me:top-artists', 'list', '--max-items', '1'] },
      { args: ['albums', 'retrieve', '--id', '4aawyAB9vmqN3uQ7FjRGTy'] },
    ],
  },
  {
    name: 'honcho',
    specFileName: 'openapi.json',
    goTarget: { package_name: 'honcho', production_repo: 'plastic-labs/honcho-go' },
    adaptConfig: () => undefined,
    commands: [
      'keys create',
      'workspaces get-or-create',
      'workspaces list',
      'workspaces update',
      'workspaces search',
      'workspaces deriver-status',
      'workspaces:peers list',
      'workspaces:peers get-or-create',
      'workspaces:peers update',
      'workspaces:peers chat',
      'workspaces:peers working-representation',
      'workspaces:peers search',
      'workspaces:peers card',
      'workspaces:peers:sessions list',
      'workspaces:sessions get-or-create',
      'workspaces:sessions list',
      'workspaces:sessions update',
      'workspaces:sessions delete',
      'workspaces:sessions clone',
      'workspaces:sessions get-context',
      'workspaces:sessions search',
      'workspaces:sessions summaries',
      'workspaces:sessions:messages create',
      'workspaces:sessions:messages list',
      'workspaces:sessions:messages retrieve',
      'workspaces:sessions:messages update',
      'workspaces:sessions:messages upload',
      'workspaces:sessions:peers add',
      'workspaces:sessions:peers set',
      'workspaces:sessions:peers remove',
      'workspaces:sessions:peers list',
      'workspaces:sessions:peers get-config',
      'workspaces:sessions:peers set-config',
      'workspaces:webhooks get-or-create',
      'workspaces:webhooks list',
      'workspaces:webhooks delete',
      'workspaces:webhooks test-emit',
    ],
    // The v1 Go SDK cannot take most of its methods yet (a nullable or free-form parameter).
    v1Commands: [
      'workspaces get-or-create',
      'workspaces:webhooks get-or-create',
      'workspaces:webhooks list',
      'workspaces:webhooks test-emit',
    ],
    credentials: ['--api-key', 'key'],
    calls: [
      // The mock server answers every page alike, so a list without a cap has no end.
      {
        args: ['workspaces:webhooks', 'list', '--workspace-id', 'w1', '--max-items', '1'],
      },
      { args: ['workspaces', 'get-or-create', '--id', 'w1'] },
      {
        args: ['workspaces:sessions', 'delete', '--workspace-id', 'w1', '--session-id', 's1'],
      },
      {
        args: ['workspaces:sessions:peers', 'set', '--workspace-id', 'w1', '--session-id', 's1'],
        input: '{}',
      },
    ],
  },
];

/**
 * Stages a project as a user sets one up: the spec, the config with `targets.go` and `targets.cli: {}`, and the
 * workspace file.
 *
 * @param fixture - the vendored spec and config.
 * @param surface - the Go surface the SDK is written on.
 * @param directory - the project's directory; anything already there is removed first.
 */
export function stageCliProject(fixture: ICliFixture, surface: GoSurface, directory: string): void {
  const source = join(fixturesDirectory, fixture.name);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(join(directory, '.stainlex'), { recursive: true });
  copyFileSync(join(source, fixture.specFileName), join(directory, fixture.specFileName));
  const config = parseDocument(readFileSync(join(source, 'stainless.yml'), 'utf8'));
  const goOptions = surface === GoSurface.v2 ? { options: { enable_v2: true } } : {};
  config.setIn(['targets', 'go'], config.createNode({ ...fixture.goTarget, ...goOptions }));
  config.setIn(['targets', 'cli'], config.createNode({}));
  fixture.adaptConfig(config);
  writeFileSync(join(directory, 'stainlex.yml'), String(config));
  writeFileSync(
    join(directory, '.stainlex/workspace.json'),
    JSON.stringify({
      openapi_spec: `../${fixture.specFileName}`,
      stainless_config: '../stainlex.yml',
      targets: { go: { output_path: '../out/go' }, cli: { output_path: '../out/cli' } },
    }),
  );
}

/**
 * Lists the commands of a written CLI, by the comment above each.
 *
 * @param cliDirectory - the CLI's folder.
 * @returns what is typed after the program's name, sorted.
 */
export function listWrittenCommands(cliDirectory: string): readonly string[] {
  const commandDirectory = join(cliDirectory, 'pkg/cmd');
  return readdirSync(commandDirectory)
    .flatMap((name) => [
      ...readFileSync(join(commandDirectory, name), 'utf8').matchAll(
        /^\/\/ \w+ is the command \S+ (.+)\.$/gmu,
      ),
    ])
    .map(([, command = '']) => command)
    .sort();
}

/**
 * Compiles a written CLI against the Go SDK beside it, as the build's checks do.
 *
 * @param directory - the staged project, built.
 * @returns the program's path.
 */
export async function compileWrittenCli(directory: string): Promise<string> {
  const cliDirectory = join(directory, 'out/cli');
  const goDirectory = join(directory, 'out/go');
  const goMod = readFileSync(join(cliDirectory, 'go.mod'), 'utf8');
  const [, goVersion = ''] = /^go (\S+)$/mu.exec(goMod) ?? [];
  const [, sdkModule = ''] =
    /^module (\S+)$/mu.exec(readFileSync(join(goDirectory, 'go.mod'), 'utf8')) ?? [];
  const [, sdkVersion = ''] = goMod.split(`${sdkModule} `)[1]?.match(/^(\S+)/u) ?? [];
  const workspacePath = join(directory, 'go.work');
  writeFileSync(
    workspacePath,
    [
      `go ${goVersion}`,
      `use ${JSON.stringify(cliDirectory)}`,
      `use ${JSON.stringify(goDirectory)}`,
      `replace ${sdkModule} ${sdkVersion} => ${JSON.stringify(goDirectory)}`,
      '',
    ].join('\n'),
  );
  const [binaryName = ''] = readdirSync(join(cliDirectory, 'cmd'));
  const binary = join(directory, `${binaryName}.exe`);
  const outcome = await runTool(
    'go',
    ['build', '-o', binary, `./cmd/${binaryName}`],
    cliDirectory,
    {
      ...resolveSeededCheckEnvironment(repositoryRoot),
      GOWORK: workspacePath,
      GOFLAGS: '-mod=readonly',
    },
  );
  expect(outcome.exitCode, outcome.output).toBe(0);
  return binary;
}

/**
 * Runs commands of a compiled CLI against the mock server of its own spec.
 *
 * @param binary - the program.
 * @param directory - the staged project, whose CLI holds the mock server's spec.
 * @param calls - the commands.
 * @returns how each ended, in order.
 */
export async function runAgainstMockServer(
  binary: string,
  directory: string,
  calls: readonly ICliCall[],
): Promise<ReadonlyArray<SpawnSyncReturns<string>>> {
  return serveMock(join(directory, 'out/cli/scripts/mock-spec.json'), (baseUrl) =>
    calls.map(({ args, input = '' }) =>
      spawnSync(binary, ['--base-url', baseUrl, ...args], {
        encoding: 'utf8',
        input,
        timeout: callTimeoutMs,
      }),
    ),
  );
}

/**
 * Runs `stainlex build --target go --target cli`, both targets' checks included, on the seeded Go module cache.
 *
 * @param directory - the staged project.
 * @param options - further options, as `--skip-tests`.
 * @returns how it ended and its result.
 */
export function buildCliProject(
  directory: string,
  options: readonly string[] = [],
): Promise<ICliRun> {
  return runJson(
    directory,
    ['build', '--target', 'go', '--target', 'cli', '--offline', ...options],
    cliBuildTimeoutMs,
    shippedCliEnvironment,
  );
}
