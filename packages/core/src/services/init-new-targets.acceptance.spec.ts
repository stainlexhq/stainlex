import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { DiagnosticSeverity, FailOnThreshold } from '@stainlex/diagnostics';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IInitRequest } from '../interfaces/i-init-request.js';
import type { IStainlexCore } from '../interfaces/i-stainlex-core.js';
import { CryptoRandom } from './crypto.random.js';
import { SystemClock } from './system.clock.js';
import { TargetCheckService } from './target-check.service.js';

const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-init-new-targets-'));

const spec = [
  'openapi: 3.0.3',
  'info: { title: Accounts, version: 1.0.0 }',
  'servers: [{ url: https://api.example.com }]',
  'paths:',
  '  /accounts:',
  '    get:',
  '      responses:',
  "        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Account' } } } }",
  'components:',
  '  schemas:',
  '    Account: { type: object, properties: { id: { type: string } } }',
  '',
].join('\n');

/** A Stainless config that enables TypeScript and the extra target lines. */
const configFor = (targetLines: readonly string[]): string =>
  [
    'organization: { name: acme }',
    'environments: { production: https://api.example.com }',
    'targets:',
    '  typescript: { package_name: acme }',
    ...targetLines,
    'resources:',
    '  accounts:',
    '    models: { account: Account }',
    '    methods: { list: get /accounts }',
    '',
  ].join('\n');

const goLine = '  go: { package_name: acme, production_repo: acme/acme-go }';

/** Runs git in a directory with a fixed identity. */
function git(directory: string, ...gitArguments: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=stainlex', '-c', 'user.email=stainlex@example.invalid', ...gitArguments],
    { cwd: directory, encoding: 'utf8' },
  ).trim();
}

/** A committed Stainless project whose workspace gives only the SDKs an output path. */
function createProject(
  name: string,
  targetLines: readonly string[],
  configName = 'stainless.yml',
): string {
  const directory = join(temporaryRoot, name);
  const workspace = {
    openapi_spec: '../openapi.yml',
    stainless_config: `../${configName}`,
    targets: {
      typescript: { output_path: '../out/typescript' },
      go: { output_path: '../out/go' },
    },
  };
  const files = {
    'openapi.yml': spec,
    [configName]: configFor(targetLines),
    '.stainless/workspace.json': JSON.stringify(workspace),
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
  git(directory, 'init', '-q', '-b', 'main');
  git(directory, 'config', 'core.autocrlf', 'false');
  git(directory, 'add', '.');
  git(directory, 'commit', '-q', '-m', 'project');
  return directory;
}

const buildRequestFor = (directory: string): IBuildRequest => ({
  startDirectory: directory,
  configOverride: null,
  specOverrides: [],
  isVerbose: false,
  allowRemoteRefs: false,
  failOn: FailOnThreshold.error,
  isTestStepSkipped: true,
  isIntegrating: false,
  isPushing: false,
  isResuming: false,
});

const initRequestFor = (directory: string): IInitRequest => ({
  ...buildRequestFor(directory),
  org: null,
  from: null,
  apiName: null,
  isDirtyAllowed: false,
});

const createCore = (): IStainlexCore =>
  createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });

/** Builds a project with no toolchain, and returns the targets it wrote, in order of name. */
async function listBuiltTargets(directory: string): Promise<readonly string[]> {
  vi.spyOn(TargetCheckService.prototype, 'check').mockResolvedValue({
    outcome: TargetCheckOutcome.passed,
    uncheckedReason: null,
  });
  const build = await createCore().build(buildRequestFor(directory));
  expect(build).toMatchObject({ isFailing: false, error: null });
  return build.writtenTargets.map(({ target }) => target).sort();
}

/** The output paths `.stainlex/workspace.json` gives. */
const readOutputPaths = (directory: string): unknown =>
  (
    JSON.parse(readFileSync(join(directory, '.stainlex', 'workspace.json'), 'utf8')) as {
      targets: unknown;
    }
  ).targets;

const sdkPaths = {
  typescript: { output_path: '../out/typescript' },
  go: { output_path: '../out/go' },
};

/**
 * An upgrade from 0.3, where `cli`, `docs` and `openapi` were ignored with a Warning, so a project may
 * enable one with no output path (R92). `init` must leave a project that builds.
 */
describe('init and the targets 0.3 ignored (R92)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('gives cli, docs and openapi the output path of a new project, and the build passes', async () => {
    const directory = createProject('buildable', [
      goLine,
      '  cli: {}',
      '  openapi: {}',
      '  docs: {}',
    ]);

    const outcome = await createCore().init(initRequestFor(directory));

    expect(outcome).toMatchObject({ isFailing: false, error: null });
    expect(readOutputPaths(directory)).toEqual({
      ...sdkPaths,
      cli: { output_path: '../sdks/cli' },
      docs: { output_path: '../sdks/docs' },
      openapi: { output_path: '../sdks/openapi' },
    });
    expect(readFileSync(join(directory, 'stainlex.yml'), 'utf8')).toContain('  cli: {}\n');
    expect(outcome.diagnostics.map(({ message }) => message)).toContainEqual(
      expect.stringContaining('targets.cli.output_path is `../sdks/cli`'),
    );
    expect(await listBuiltTargets(directory)).toEqual([
      'cli',
      'docs',
      'go',
      'openapi',
      'typescript',
    ]);
  });

  it.each(['docs', 'openapi'])(
    'a project whose %s has no output path keeps its SDKs after init',
    async (target) => {
      const directory = createProject(`only-${target}`, [`  ${target}: {}`]);

      expect(await createCore().init(initRequestFor(directory))).toMatchObject({
        isFailing: false,
        error: null,
      });

      expect(readOutputPaths(directory)).toEqual({
        ...sdkPaths,
        [target]: { output_path: `../sdks/${target}` },
      });
      expect(await listBuiltTargets(directory)).toEqual([target, 'typescript'].sort());
    },
  );

  it.each([
    [
      'no-go',
      ['  cli: { binary_name: acme }'],
      'the CLI is written over the Go SDK',
      ['typescript'],
    ],
    [
      'go-skipped',
      ['  go: { skip: true }', '  cli: { binary_name: acme }'],
      'over the Go SDK',
      ['typescript'],
    ],
    [
      'no-repository',
      [
        '  go: { package_name: acme, options: { go_module_path_override: example.com/acme } }',
        '  cli: { binary_name: acme }',
      ],
      'nothing names the repository of its Go module',
      ['go', 'typescript'],
    ],
  ])(
    'skips a cli that cannot be built, says why, and the SDKs build: %s',
    async (name, lines, why, builtTargets) => {
      const directory = createProject(name, lines);

      const outcome = await createCore().init(initRequestFor(directory));

      expect(outcome).toMatchObject({ isFailing: false, error: null });
      expect(readFileSync(join(directory, 'stainlex.yml'), 'utf8')).toContain(
        '  cli: { binary_name: acme, skip: true }\n',
      );
      expect(readOutputPaths(directory)).toEqual(sdkPaths);
      expect(outcome.diagnostics).toContainEqual(
        expect.objectContaining({
          code: 'Import/PartialMapping',
          severity: DiagnosticSeverity.warning,
          message: expect.stringContaining(why) as unknown,
          fix: expect.stringContaining('remove `skip: true`') as unknown,
        }),
      );
      expect(await listBuiltTargets(directory)).toEqual(builtTargets);
    },
  );

  it('mends the stainlex.yml of a 0.3 project, whose workspace file alone moves', async () => {
    const directory = createProject('own-name', ['  cli: {}'], 'stainlex.yml');

    const outcome = await createCore().init(initRequestFor(directory));

    expect(outcome).toMatchObject({ isFailing: false, configPath: 'stainlex.yml' });
    expect(readFileSync(join(directory, 'stainlex.yml'), 'utf8')).toBe(
      configFor(['  cli: { skip: true }']),
    );
  });

  it('migrate previews the same, and writes nothing', async () => {
    const directory = createProject('preview', ['  cli: {}', '  openapi: {}']);

    const preview = await createCore().migrate({
      ...buildRequestFor(directory),
      from: null,
      apiName: null,
      org: null,
      targets: [],
      isDirtyAllowed: false,
      exportCheck: null,
      isWrite: false,
    });

    expect(preview.isFailing).toBe(false);
    expect(preview.markdown).toContain('targets.cli has `skip: true`');
    expect(preview.markdown).toContain('targets.openapi.output_path is `../sdks/openapi`');
    expect(existsSync(join(directory, '.stainlex'))).toBe(false);
    expect(git(directory, 'status', '--porcelain')).toBe('');
  });
});
