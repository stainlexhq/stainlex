import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createBootstrapModule } from '@stainlex/bootstrap';
import { ModelNamingService } from '@stainlex/sdk-model';
import { SpecPointerService } from '@stainlex/openapi';
import { DiagnosticSeverity, FailOnThreshold, type IDiagnostic } from '@stainlex/diagnostics';
import { createMigrateModule, MigrationKeyStatus } from '@stainlex/migrate';
import { createMockServerModule } from '@stainlex/mock-server';
import { GitBranchService, GitRepositoryService } from '@stainlex/repo';
import { NodeFileSystem } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { stainlexVersion } from './constants/stainlex-version.constant.js';
import { createStainlexCore } from './core.module.js';
import { ChildProcessService } from './services/child-process.service.js';
import { EnvService } from './services/env.service.js';
import { ToolchainService } from './services/toolchain.service.js';
import { MissingOutputPathException } from './exceptions/missing-output-path.exception.js';
import { TargetSelectionInvalidException } from './exceptions/target-selection-invalid.exception.js';
import { createConfigModule, SpecFileNotFoundException } from '@stainlex/config';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import type { IBuildRequest } from './interfaces/i-build-request.js';
import { replaceOnce } from '../../../test/support/replace-once.mjs';

const fixtureDirectory = fileURLToPath(new URL('../../../test/fixtures/acme/m0/', import.meta.url));

/**
 * The stop rules of the pipeline, through the real composition root. None of these runs reaches a
 * target's lint or test step, so they need no toolchain and run from the OS temp directory; the full
 * build is the end-to-end suite's.
 */
describe('createStainlexCore', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-core-'));
  let counter = 0;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Copies the acme fixture and applies an edit to one of its files.
   *
   * @returns a request for the copy.
   */
  function prepareFixture(
    file: string,
    edit: (text: string) => string,
    failOn: FailOnThreshold = FailOnThreshold.error,
  ): IBuildRequest {
    counter += 1;
    const directory = join(temporaryRoot, `run-${counter}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    const path = join(directory, file);
    writeFileSync(path, edit(readFileSync(path, 'utf8')));
    return {
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    };
  }

  /** Where the fixture's workspace file sends the TypeScript output. */
  function outputPathOf(request: IBuildRequest): string {
    return join(request.startDirectory, 'out/typescript');
  }

  it('reports stainlexVersion as the generator version', () => {
    expect(core.version).toBe(stainlexVersion);
  });

  it('lint reports the findings and writes nothing', async () => {
    const request = prepareFixture('stainless.yml', (text) => text);

    const outcome = await core.lint(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Endpoint/NotConfigured',
    ]);
    expect(outcome).toMatchObject({ writtenTargets: [], isFailing: false });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it('lint under edition 2026-05-06 raises no Config/NotYetHonoured, every switch being honoured, and the V2 normalizer as Config/NormalizerV2Unverified', async () => {
    const request = prepareFixture('stainless.yml', (text) => `edition: 2026-05-06\n${text}`);
    const switchCodes = ['Config/NotYetHonoured', 'Config/NormalizerV2Unverified'];

    const outcome = await core.lint(request);

    expect(
      outcome.diagnostics
        .filter((diagnostic) => switchCodes.includes(diagnostic.code))
        .map((diagnostic) => [
          diagnostic.code,
          diagnostic.severity,
          diagnostic.message.slice(0, 22),
        ]),
    ).toEqual([['Config/NormalizerV2Unverified', 'warning', 'The V2 normalizer, whi']]);
    expect(outcome.isFailing).toBe(false);
  });

  /**
   * Moves the fixture's workspace file to `.stainlex/workspace.json`, the only place a
   * `generator_version` is read from, and pins it.
   */
  function pinGeneratorVersion(request: IBuildRequest, version: string): void {
    const stainlessDirectory = join(request.startDirectory, '.stainless');
    const workspaceText = readFileSync(join(stainlessDirectory, 'workspace.json'), 'utf8');
    rmSync(stainlessDirectory, { recursive: true });
    mkdirSync(join(request.startDirectory, '.stainlex'));
    writeFileSync(
      join(request.startDirectory, '.stainlex/workspace.json'),
      replaceOnce(
        workspaceText,
        '{"openapi_spec"',
        `{"generator_version":"${version}","openapi_spec"`,
      ),
    );
  }

  it('f3-acceptance-4: a workspace pinned to 0.0.0-other stops build before any file is written', async () => {
    const request = prepareFixture('stainless.yml', (text) => text);
    pinGeneratorVersion(request, '0.0.0-other');

    const outcome = await core.build({ ...request, failOn: FailOnThreshold.never });

    expect(
      outcome.diagnostics.filter(
        (diagnostic) => diagnostic.code === 'Config/GeneratorVersionMismatch',
      ),
    ).toMatchObject([
      {
        severity: 'error',
        location: { config: { file: '.stainlex/workspace.json', keyPath: 'generator_version' } },
      },
    ]);
    expect(outcome.diagnostics[0]?.message).toContain('0.0.0-other');
    expect(outcome.diagnostics[0]?.message).toContain(core.version);
    expect(outcome).toMatchObject({ writtenTargets: [], failedTargets: [], isFailing: true });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it('a workspace pinned to the running version raises nothing', async () => {
    const request = prepareFixture('stainless.yml', (text) => text);
    pinGeneratorVersion(request, core.version);

    const outcome = await core.lint(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Endpoint/NotConfigured',
    ]);
  });

  it('with isVerbose, Config/EditionsResolved names 2026-01-30 and perEndpointSecurity', async () => {
    const request = prepareFixture(
      'stainless.yml',
      (text) => `edition: 2026-01-30
${text}`,
    );

    const quiet = await core.lint(request);
    const verbose = await core.lint({ ...request, isVerbose: true });

    expect(quiet.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      'Config/EditionsResolved',
    );
    const resolved = verbose.diagnostics.find(
      (diagnostic) => diagnostic.code === 'Config/EditionsResolved',
    );
    expect(resolved?.message).toContain('2026-01-30');
    expect(resolved?.message).toContain('perEndpointSecurity');
  });

  // Every edition switch is honoured since task 107 (typescriptPnpm), so a skipped target's edition
  // raises nothing; the Note downgrade for an unhonoured switch is covered in edition.service.spec.ts.
  it('lint raises no Config/NotYetHonoured for a skipped target edition, and passes (skip itself is honoured)', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(
        text,
        'typescript: { package_name: acme }',
        'typescript: { package_name: acme, skip: true, edition: typescript.2025-10-10 }',
      ),
    );

    const outcome = await core.lint(request);

    expect(
      outcome.diagnostics
        .filter((diagnostic) => diagnostic.code === 'Config/NotYetHonoured')
        .map((diagnostic) => [diagnostic.severity, diagnostic.location.config?.keyPath]),
    ).toEqual([]);
    expect(outcome.isFailing).toBe(false);
  });

  /** Appends a `diagnostics.ignored` section, given as the YAML lines under `ignored:`. */
  function withIgnored(ignoredYaml: string, failOn?: FailOnThreshold): IBuildRequest {
    return prepareFixture(
      'stainless.yml',
      (text) => `${text}diagnostics:\n  ignored:\n${ignoredYaml}`,
      failOn,
    );
  }

  it('lint omits what diagnostics.ignored suppresses, and the exit follows the rest', async () => {
    const request = withIgnored('    Endpoint/NotConfigured: true\n', FailOnThreshold.note);

    const outcome = await core.lint(request);

    expect(outcome.diagnostics).toEqual([]);
    expect(outcome.isFailing).toBe(false);
  });

  it('a plain-string entry "get /internal/health" suppresses Endpoint/NotConfigured at that operation', async () => {
    const request = withIgnored('    Endpoint/NotConfigured:\n      - get /internal/health\n');

    const outcome = await core.lint(request);

    expect(outcome.diagnostics).toEqual([]);
  });

  it('f4-acceptance-2: a location entry that matches nothing yields one Config/UnusedIgnore naming the entry', async () => {
    const request = withIgnored(
      '    Endpoint/NotConfigured:\n      - { location: get /gone, reason: removed }\n',
    );

    const outcome = await core.lint(request);

    expect(outcome.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity])).toEqual(
      [
        ['Endpoint/NotConfigured', 'note'],
        ['Config/UnusedIgnore', 'note'],
      ],
    );
    expect(outcome.diagnostics[1]?.message).toContain('/paths/~1gone/get');
  });

  it('f4-acceptance-5: ignoring OpenAPISpecFatalError is Config/FatalNotSuppressible, and the Fatal still stops the run', async () => {
    const request = prepareFixture('openapi.yml', () => 'openapi: [unclosed\n');
    const configPath = join(request.startDirectory, 'stainless.yml');
    writeFileSync(
      configPath,
      `${readFileSync(configPath, 'utf8')}diagnostics:\n  ignored:\n    OpenAPISpecFatalError: true\n`,
    );

    const outcome = await core.lint(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(
      expect.arrayContaining(['Config/FatalNotSuppressible', 'OpenAPISpecFatalError']),
    );
    expect(outcome.isFailing).toBe(true);
  });

  it('lint never reports an ignore of TestCommandError as unused', async () => {
    const request = withIgnored('    TestCommandError: true\n');

    const outcome = await core.lint(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Endpoint/NotConfigured',
    ]);
  });

  it('lint never reports an ignore of ReadmeExample/TypeCheckFailed as unused: only build type-checks the README (Gate TS-6)', async () => {
    const request = withIgnored('    ReadmeExample/TypeCheckFailed: true\n');

    const outcome = await core.lint(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Endpoint/NotConfigured',
    ]);
  });

  it('reports no stale ignore when the config is invalid', async () => {
    const request = prepareFixture(
      'stainless.yml',
      (text) =>
        `${replaceOnce(text, 'typescript: { package_name: acme }', 'typescript: { package_name: 5 }')}diagnostics:\n  ignored:\n    Model/Recommended: true\n`,
    );

    const outcome = await core.lint(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      'Config/UnusedIgnore',
    );
  });

  it('stops before the SDK model on an invalid config: failing, nothing written', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(text, 'typescript: { package_name: acme }', 'typescript: { package_name: 5 }'),
    );

    const outcome = await core.build(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      'Config/SchemaViolation',
    );
    expect(outcome).toMatchObject({ writtenTargets: [], isFailing: true });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it('fails a build that stops on an invalid config even with --fail-on never, as nothing was written', async () => {
    const request = prepareFixture(
      'stainless.yml',
      (text) =>
        replaceOnce(text, 'typescript: { package_name: acme }', 'typescript: { package_name: 5 }'),
      FailOnThreshold.never,
    );

    const outcome = await core.build(request);

    expect(outcome).toMatchObject({ writtenTargets: [], error: null, isFailing: true });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it('fails a build on a spec that is not valid OpenAPI even with --fail-on never', async () => {
    const request = prepareFixture(
      'openapi.yml',
      (text) => replaceOnce(text, 'title: Acme API', 'title: [Acme API]'),
      FailOnThreshold.never,
    );

    const outcome = await core.build(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toContain('OAS/NotValid');
    expect(outcome).toMatchObject({ writtenTargets: [], isFailing: true });
  });

  it('leaves the exit of lint to --fail-on when it stops on an invalid config', async () => {
    const request = prepareFixture(
      'stainless.yml',
      (text) =>
        replaceOnce(text, 'typescript: { package_name: acme }', 'typescript: { package_name: 5 }'),
      FailOnThreshold.never,
    );

    const outcome = await core.lint(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      'Config/SchemaViolation',
    );
    expect(outcome.isFailing).toBe(false);
  });

  it('transformSpec gives no document and fails, even with --fail-on never, on an invalid config or a Fatal', async () => {
    const invalidConfig = prepareFixture(
      'stainless.yml',
      (text) =>
        replaceOnce(text, 'typescript: { package_name: acme }', 'typescript: { package_name: 5 }'),
      FailOnThreshold.never,
    );
    const fatal = prepareFixture(
      'openapi.yml',
      () => 'openapi: [unclosed\n',
      FailOnThreshold.never,
    );

    const invalidConfigOutcome = await core.transformSpec(invalidConfig);
    const fatalOutcome = await core.transformSpec(fatal);

    expect(invalidConfigOutcome).toMatchObject({ document: null, isFailing: true });
    expect(invalidConfigOutcome.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      'Config/SchemaViolation',
    );
    expect(fatalOutcome).toMatchObject({ document: null, isFailing: true });
    expect(fatalOutcome.diagnostics.map((diagnostic) => diagnostic.severity)).toContain('fatal');
  });

  it('transformSpec reports no ignore of an SDK-model code as unused', async () => {
    const request = prepareFixture(
      'stainless.yml',
      (text) => `${text}diagnostics:\n  ignored:\n    Endpoint/NotConfigured: true\n`,
    );

    const outcome = await core.transformSpec(request);

    expect(outcome.document).toMatchObject({ openapi: '3.0.3' });
    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      'Config/UnusedIgnore',
    );
  });

  it('turns a Fatal into a failing outcome holding it, with nothing written', async () => {
    const request = prepareFixture('openapi.yml', () => 'openapi: [unclosed\n');

    const outcome = await core.build(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.severity)).toContain('fatal');
    expect(outcome).toMatchObject({ writtenTargets: [], isFailing: true });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it('fails a Fatal even with --fail-on never', async () => {
    const request = prepareFixture(
      'openapi.yml',
      () => 'openapi: [unclosed\n',
      FailOnThreshold.never,
    );

    expect((await core.build(request)).isFailing).toBe(true);
  });

  it('refuses to build a target with no output path, and keeps the findings beside the error', async () => {
    const request = prepareFixture('.stainless/workspace.json', () =>
      JSON.stringify({ openapi_spec: '../openapi.yml', stainless_config: '../stainless.yml' }),
    );

    const outcome = await core.build(request);

    expect(outcome.error).toBeInstanceOf(MissingOutputPathException);
    expect(outcome.error?.message).toContain(
      'Add targets.typescript.output_path to .stainlex/workspace.json',
    );
    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Endpoint/NotConfigured',
    ]);
    expect(outcome).toMatchObject({ writtenTargets: [], failedTargets: [], isFailing: true });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it("returns a missing spec as the outcome's error, with the config findings kept", async () => {
    // A finding of stage 3 (validation), which runs before the spec is looked for in stage 5.
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(text, 'typescript: { package_name: acme }', 'typescript: { package_name: 5 }'),
    );
    rmSync(join(request.startDirectory, '.stainless'), { recursive: true });
    rmSync(join(request.startDirectory, 'openapi.yml'));

    const outcome = await core.lint(request);

    expect(outcome.error).toBeInstanceOf(SpecFileNotFoundException);
    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      'Config/SchemaViolation',
    );
    expect(outcome.isFailing).toBe(true);
  });

  it.each([
    ['build', 'a workspace file with a trailing comma', '.stainless/workspace.json', 3],
    ['lint', 'a workspace file with a trailing comma', '.stainless/workspace.json', 3],
  ] as const)(
    '%s ends with the located UserGeneratedFatalError for %s, failing and writing nothing',
    async (command, _label, file, line) => {
      const request = prepareFixture(file, () => '{\n  "openapi_spec": "../openapi.yml",\n}\n');

      const outcome = await core[command](request);

      expect(outcome.diagnostics).toHaveLength(1);
      expect(outcome.diagnostics[0]).toMatchObject({
        code: 'UserGeneratedFatalError',
        severity: 'fatal',
        location: { spec: null, config: { file, line } },
      });
      expect(outcome).toMatchObject({
        writtenTargets: [],
        failedTargets: [],
        error: null,
        isFailing: true,
      });
      expect(existsSync(outputPathOf(request))).toBe(false);
    },
  );

  it('ends with a located UserGeneratedFatalError for an unclosed flow map in the config', async () => {
    const request = prepareFixture('stainless.yml', () => 'organization: {name: acme\nname: x\n');

    const outcome = await core.build(request);

    expect(outcome.diagnostics).toHaveLength(1);
    expect(outcome.diagnostics[0]).toMatchObject({
      code: 'UserGeneratedFatalError',
      location: { config: { line: 2 } },
    });
    expect(outcome).toMatchObject({ writtenTargets: [], error: null, isFailing: true });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it('writes nothing for a target with skip: true', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(text, 'typescript: { package_name: acme }', 'typescript: { skip: true }'),
    );

    const outcome = await core.build(request);

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      'Config/SchemaViolation',
    );
    expect(outcome).toMatchObject({
      writtenTargets: [],
      failedTargets: [],
      error: null,
      isFailing: false,
    });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it('stops a build on duplicate operations across --spec roots: every duplicate reported, nothing written', async () => {
    const request = prepareFixture('stainless.yml', (text) => text);
    copyFileSync(
      join(request.startDirectory, 'openapi.yml'),
      join(request.startDirectory, 'second.yml'),
    );

    const outcome = await core.build({ ...request, specOverrides: ['openapi.yml', 'second.yml'] });

    const codes = outcome.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes.length).toBeGreaterThan(1);
    expect(new Set(codes)).toEqual(new Set(['OAS/DuplicateOperation']));
    expect(outcome).toMatchObject({
      writtenTargets: [],
      failedTargets: [],
      error: null,
      isFailing: true,
    });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });
});

describe('createStainlexCore().build --target (D110)', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-core-target-'));
  let counter = 0;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Copies the acme fixture with its `typescript` target block replaced.
   *
   * @param targetBlocks - the blocks under `targets`, in place of the fixture's one.
   * @param isMapped - whether the workspace file keeps mapping typescript to an output path.
   * @returns a build request for the copy, with nothing selected.
   */
  function prepareTargets(targetBlocks: string, isMapped: boolean): IBuildRequest {
    counter += 1;
    const directory = join(temporaryRoot, `run-${counter}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    const configPath = join(directory, 'stainless.yml');
    writeFileSync(
      configPath,
      replaceOnce(
        readFileSync(configPath, 'utf8'),
        'typescript: { package_name: acme }',
        targetBlocks,
      ),
    );
    if (!isMapped) {
      writeFileSync(
        join(directory, '.stainless/workspace.json'),
        '{"openapi_spec":"../openapi.yml","stainless_config":"../stainless.yml"}\n',
      );
    }
    return {
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    };
  }

  /** Tells whether a finding fails the build at the default threshold. */
  const isError = ({ severity }: IDiagnostic): boolean => severity === DiagnosticSeverity.error;

  /** Two enabled targets, neither mapped: the build stops at the first one it would write. */
  const twoTargets = 'typescript: { package_name: acme }\n  python: { package_name: acme }';

  it.each([['typescript'], ['python']])(
    'builds only the selected target: --target %s stops at that target alone',
    async (target) => {
      const outcome = await core.build({
        ...prepareTargets(twoTargets, false),
        selectedTargets: [target],
      });

      expect(outcome.error).toBeInstanceOf(MissingOutputPathException);
      expect(outcome.error).toMatchObject({ target });
    },
  );

  it("judges a Go-owned spec extension by the --target selection, as the config's keys are (R41, R44)", async () => {
    const goExtensionFindings = async (
      selectedTargets: readonly string[] | undefined,
    ): Promise<readonly IDiagnostic[]> => {
      const request = prepareTargets(
        'go: { package_name: acme }\n  python: { package_name: acme }',
        false,
      );
      const specPath = join(request.startDirectory, 'openapi.yml');
      writeFileSync(
        specPath,
        replaceOnce(
          readFileSync(specPath, 'utf8'),
          '              type: object\n              required:\n                - name\n',
          '              type: object\n              x-stainless-go-rename-response-model: true\n              required:\n                - name\n',
        ),
      );
      const outcome = await core.build({ ...request, selectedTargets });
      return outcome.diagnostics.filter(({ message }) =>
        message.startsWith('x-stainless-go-rename-response-model'),
      );
    };

    const pythonOnly = await goExtensionFindings(['python']);
    const everyTarget = await goExtensionFindings(undefined);

    expect(pythonOnly.map(({ code, severity }) => [code, severity])).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.note],
    ]);
    expect(everyTarget.map(({ code, severity }) => [code, severity])).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.error],
    ]);
    expect(everyTarget[0]?.message).toContain('go');
  });

  it('a --target selection leaves only Notes for a key of a target it does not build (R41)', async () => {
    const request = prepareTargets(
      'go: { package_name: acme, options: { code_style: v2 } }\n  python: { package_name: acme }',
      false,
    );

    const pythonOnly = await core.build({ ...request, selectedTargets: ['python'] });
    const everyTarget = await core.build(request);

    expect(pythonOnly.error).toBeInstanceOf(MissingOutputPathException);
    expect(pythonOnly.diagnostics.filter(isError)).toEqual([]);
    expect(
      everyTarget.diagnostics
        .filter(({ message }) => message.startsWith('targets.go.options.code_style'))
        .map(({ severity }) => severity),
    ).toEqual([DiagnosticSeverity.error]);
  });

  it('keeps every enabled target without --target: the first unmapped one stops the build', async () => {
    const outcome = await core.build(prepareTargets(twoTargets, false));

    expect(outcome.error).toBeInstanceOf(MissingOutputPathException);
    expect(outcome.error).toMatchObject({ target: 'typescript' });
  });

  it.each([
    ['an unknown target', 'kotlin', 'typescript: { package_name: acme }', 'no targets.kotlin'],
    [
      'a disabled target',
      'python',
      'typescript: { package_name: acme }\n  python: { package_name: acme, skip: true }',
      'targets.python sets skip: true',
    ],
    [
      'a target with no writer',
      'ruby',
      'typescript: { package_name: acme }\n  ruby: { gem_name: acme }',
      'stainlex has no writer for it yet',
    ],
    [
      'node, which the config names and the loader reads as typescript',
      'node',
      'node: { package_name: acme }',
      'targets.node is built as the typescript target; pass --target typescript',
    ],
  ])(
    'refuses %s as a usage error naming it, and writes nothing',
    async (_name, target, blocks, reason) => {
      const request = prepareTargets(blocks, true);

      const outcome = await core.build({ ...request, selectedTargets: ['typescript', target] });

      expect(outcome.error).toBeInstanceOf(TargetSelectionInvalidException);
      expect(outcome.error).toMatchObject({ code: 'targetSelectionInvalid', exitCode: 2, target });
      expect(outcome.error?.message).toContain(reason);
      expect(outcome.writtenTargets).toEqual([]);
      expect(existsSync(join(request.startDirectory, 'out/typescript'))).toBe(false);
    },
  );
});

describe('createStainlexCore().describeWorkspace', () => {
  it('exposes the workspace root its paths are relative to, found above the start directory', () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'stainlex-core-root-'));
    try {
      cpSync(fixtureDirectory, workspaceRoot, { recursive: true });
      const startDirectory = join(workspaceRoot, 'api/v1');
      mkdirSync(startDirectory, { recursive: true });
      const core = createStainlexCore({
        clock: { now: () => new Date(0) },
        random: { nextFloat: () => 0.5 },
      });

      const status = core.describeWorkspace({
        startDirectory,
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

      expect(resolve(status.rootDirectory)).toBe(resolve(workspaceRoot));
      expect(status.workspace.targetOutputPaths).toEqual([
        { target: 'typescript', outputPath: 'out/typescript' },
      ]);
    } finally {
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});

describe('the package modules', () => {
  it('resolves the bootstrap and migrate modules', () => {
    const bootstrapModule = createBootstrapModule(
      new SpecPointerService(),
      createConfigModule(createSourcePositionsModule().yamlSourceService).editionService,
      new YamlEditService(),
      new ModelNamingService(),
    );

    expect(Object.keys(bootstrapModule).sort()).toEqual([
      'authGuessService',
      'initYamlEmitterService',
      'methodGuessService',
      'modelGuessService',
      'paginationGuessService',
      'resourceGuessService',
      'specWalkService',
    ]);
    expect(
      Object.keys(
        createMigrateModule(
          createConfigModule(createSourcePositionsModule().yamlSourceService),
          {
            fileSystem: new NodeFileSystem(),
            gitRepositoryService: new GitRepositoryService(
              new ChildProcessService(new EnvService(), 0),
              'git',
            ),
            gitBranchService: new GitBranchService(
              new ChildProcessService(new EnvService(), 0),
              'git',
            ),
          },
          { now: () => new Date(0) },
          {
            processRunner: new ChildProcessService(new EnvService(), 0),
            toolchain: new ToolchainService(new EnvService()),
            mockServer: createMockServerModule(new ChildProcessService(new EnvService(), 0))
              .mockServer,
            limits: { timeoutMs: 1_000, outputLimitChars: 1_000 },
            inheritedPythonPath: null,
            checkEnvironments: {
              lease: () => Promise.reject(new Error('no check environment in this spec')),
            },
          },
        ),
      ),
    ).toEqual([
      'adoptionDatePairingService',
      'adoptionInputPinningService',
      'adoptionLayoutService',
      'adoptionPreconditionService',
      'adoptionReleaseStateService',
      'adoptionWorkflowScanService',
      'adoptionWorkspaceService',
      'configImporters',
      'importDetectionService',
      'importPlanApplyService',
      'adoptionDriftService',
      'adoptionInvariantService',
      'adoptionReportService',
      'createAdoptionForgeSteps',
      'exportCheckService',
      'migrationClassificationService',
      'migrationReportService',
      'migrationRewriteService',
      'parityRunnerService',
    ]);
  });
});

describe('createStainlexCore().describeConfigKey (M11 task 845)', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });

  it('describes targets.typescript.package_name as honoured by F21 in phase 1', () => {
    expect(core.describeConfigKey('targets.typescript.package_name')).toEqual({
      keyPath: 'targets.typescript.package_name',
      status: MigrationKeyStatus.honoured,
      owner: 'F21',
      phase: 1,
      diagnosticCode: null,
      replacement: null,
      nearestDocumentedKey: null,
    });
  });

  it('describes targets.node as renamed to targets.typescript', () => {
    expect(core.describeConfigKey('targets.node')).toMatchObject({
      keyPath: 'targets.node',
      status: MigrationKeyStatus.renamed,
      replacement: 'targets.typescript',
      nearestDocumentedKey: null,
    });
  });

  it('describes client_setings as undocumented with client_settings nearest', () => {
    expect(core.describeConfigKey('client_setings')).toEqual({
      keyPath: 'client_setings',
      status: MigrationKeyStatus.undocumented,
      owner: null,
      phase: null,
      diagnosticCode: 'Config/UndocumentedKey',
      replacement: null,
      nearestDocumentedKey: 'client_settings',
    });
  });

  it('describes targets.cli.binary_name as not yet honoured by F30', () => {
    expect(core.describeConfigKey('targets.cli.binary_name')).toMatchObject({
      keyPath: 'targets.cli.binary_name',
      status: MigrationKeyStatus.notYetHonoured,
      owner: 'F30',
      diagnosticCode: 'Config/NotYetHonoured',
      nearestDocumentedKey: null,
    });
  });
});
