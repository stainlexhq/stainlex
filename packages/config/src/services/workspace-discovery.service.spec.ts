import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, parse, sep } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createConfigModule } from '../config.module.js';
import { ConfigDiscoveryStep } from '../enums/config-discovery-step.enum.js';
import { ConfigFileNotFoundException } from '../exceptions/config-file-not-found.exception.js';
import { OutputPathOverlapException } from '../exceptions/output-path-overlap.exception.js';
import type { IDiscoveryRequest } from '../interfaces/i-discovery-request.js';
import type { IWorkspace } from '../interfaces/i-workspace.js';

const discovery = createConfigModule(
  createSourcePositionsModule().yamlSourceService,
).workspaceDiscoveryService;
const temporaryRoots: string[] = [];

/**
 * Builds a throwaway directory tree.
 *
 * @param files - POSIX paths relative to the new root, mapped to their contents. A path ending in
 *   `/` is created as an empty directory, which is how a test plants a `.git` marker.
 * @returns the new root, an absolute OS path.
 */
function createTree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-discovery-'));
  temporaryRoots.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(root, ...relativePath.split('/'));
    if (relativePath.endsWith('/')) {
      mkdirSync(path, { recursive: true });
    } else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
  }
  return root;
}

/**
 * Runs discovery from a directory with no overrides unless given.
 *
 * @param startDirectory - where stainlex is run.
 * @param overrides - the request fields to set; `isVerbose` is off by default.
 * @param collector - receives the findings; a new one by default.
 * @returns the workspace.
 */
function discoverFrom(
  startDirectory: string,
  overrides: Partial<IDiscoveryRequest> = {},
  collector = new DiagnosticCollector(diagnosticCatalogue),
): IWorkspace {
  return discovery.discover(
    {
      startDirectory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      ...overrides,
    },
    collector,
  );
}

/** Converts an OS path to the POSIX form discovery reports. */
function toPosixPath(path: string): string {
  return path.split(sep).join('/');
}

/** Runs a call that must throw, and returns what it threw. */
function captureError(call: () => void): Error {
  try {
    call();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error('Expected the call to throw an Error.');
}

/** Runs a call that must stop the run on a fatal finding, and returns that finding. */
function captureFatal(call: () => void): IDiagnostic {
  const raised = captureError(call);
  if (!(raised instanceof PipelineStoppedException)) {
    throw raised;
  }
  return raised.diagnostic;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true });
  }
});

describe('WorkspaceDiscoveryService', () => {
  it('f2-acceptance-2: finds .stainlex/workspace.json two levels up and resolves openapi_spec relative to it', () => {
    const root = createTree({
      '.git/': '',
      '.stainlex/workspace.json': JSON.stringify({
        project: 'acme',
        openapi_spec: '../api/openapi.yml',
        stainless_config: '../stainlex.yml',
        targets: { typescript: { output_path: '../sdks/typescript' } },
      }),
      'packages/app/': '',
    });

    const workspace = discoverFrom(join(root, 'packages', 'app'));

    expect(workspace).toEqual({
      rootDirectory: toPosixPath(root),
      workspaceFilePath: `${toPosixPath(root)}/.stainlex/workspace.json`,
      projectName: 'acme',
      specPaths: [`${toPosixPath(root)}/api/openapi.yml`],
      configPath: `${toPosixPath(root)}/stainlex.yml`,
      discoveryStep: ConfigDiscoveryStep.workspaceStainlessConfig,
      targetOutputPaths: [
        { target: 'typescript', outputPath: `${toPosixPath(root)}/sdks/typescript` },
      ],
      generatorVersion: null,
      generatorVersionLocation: null,
    });
  });

  it('stops discovery at the first directory containing .git', () => {
    const root = createTree({
      '.stainlex/workspace.json': JSON.stringify({ openapi_spec: 'outer.yml' }),
      'inner/.git/': '',
      'inner/app/stainlex.yml': 'organization:\n  name: acme\n',
    });
    const start = join(root, 'inner', 'app');

    const workspace = discoverFrom(start);

    expect(workspace).toEqual({
      rootDirectory: toPosixPath(start),
      workspaceFilePath: null,
      projectName: null,
      specPaths: [],
      configPath: `${toPosixPath(start)}/stainlex.yml`,
      discoveryStep: ConfigDiscoveryStep.currentDirectoryStainlexYml,
      targetOutputPaths: [],
      generatorVersion: null,
      generatorVersionLocation: null,
    });
  });

  it('prefers openapi.yml over openapi.json', () => {
    const root = createTree({
      '.git/': '',
      'stainlex.yml': '',
      'openapi.json': '',
      'openapi.yml': '',
    });

    expect(discoverFrom(root).specPaths).toEqual([`${toPosixPath(root)}/openapi.yml`]);
  });

  it('names the current-directory rule that matched', () => {
    const stainlexRoot = createTree({ '.git/': '', 'stainlex.yml': '' });

    expect(discoverFrom(stainlexRoot).discoveryStep).toBe(
      ConfigDiscoveryStep.currentDirectoryStainlexYml,
    );
  });

  it('keeps the --config and workspace stainless_config steps', () => {
    expect(ConfigDiscoveryStep.configFlag).toBe('--config');
    expect(ConfigDiscoveryStep.workspaceStainlessConfig).toBe(
      "the workspace file's stainless_config",
    );
    const flagRoot = createTree({ '.git/': '', 'stainlex.yml': '' });
    expect(discoverFrom(flagRoot, { configOverride: 'stainlex.yml' }).discoveryStep).toBe(
      ConfigDiscoveryStep.configFlag,
    );
  });

  it('finds openapi.yml in the current directory beside stainlex.yml when there is no workspace file', () => {
    const root = createTree({ '.git/': '', 'stainlex.yml': '', 'openapi.yml': '' });

    const workspace = discoverFrom(root);

    expect(workspace.configPath).toBe(`${toPosixPath(root)}/stainlex.yml`);
    expect(workspace.specPaths).toEqual([`${toPosixPath(root)}/openapi.yml`]);
  });

  it('lets an explicit config and spec win over the workspace file', () => {
    const root = createTree({
      '.git/': '',
      'stainless-workspace.json': JSON.stringify({
        openapi_spec: 'from-workspace.yml',
        stainless_config: 'from-workspace.stainlex.yml',
      }),
    });

    const workspace = discoverFrom(root, {
      configOverride: 'chosen.yml',
      specOverrides: ['specs/a.yml', 'specs/b.yml'],
    });

    expect(workspace).toMatchObject({
      configPath: `${toPosixPath(root)}/chosen.yml`,
      specPaths: [`${toPosixPath(root)}/specs/a.yml`, `${toPosixPath(root)}/specs/b.yml`],
    });
  });

  it('throws ConfigFileNotFoundException when no config file can be found', () => {
    const root = createTree({ '.git/': '' });

    expect(() => discoverFrom(root)).toThrow(ConfigFileNotFoundException);
  });

  it('raises UserGeneratedFatalError at the offending key for a workspace file of the wrong shape', () => {
    const root = createTree({
      '.git/': '',
      '.stainlex/workspace.json': '{\n  "openapi_spec": 5\n}\n',
    });

    const fatal = captureFatal(() => discoverFrom(root));

    expect(fatal.message).toContain('/openapi_spec');
    expect(fatal.location.config).toEqual({
      file: '.stainlex/workspace.json',
      line: 2,
      column: 3,
      keyPath: 'openapi_spec',
    });
  });

  it.each([
    ['openapi_spec', { openapi_spec: null }],
    ['stainless_config', { stainless_config: null }],
    ['project', { project: null }],
    ['generator_version', { generator_version: null }],
    ['targets', { targets: null }],
    ['a target entry', { targets: { typescript: null } }],
    ['output_path', { targets: { typescript: { output_path: null } } }],
  ])('raises UserGeneratedFatalError for a null %s', (_key, workspaceFile) => {
    const root = createTree({
      '.git/': '',
      'stainlex.yml': '',
      '.stainlex/workspace.json': JSON.stringify(workspaceFile),
    });

    expect(captureFatal(() => discoverFrom(root)).code).toBe('UserGeneratedFatalError');
  });

  it('raises UserGeneratedFatalError, not an internal fault, when the workspace file is a directory', () => {
    const root = createTree({ '.git/': '', '.stainlex/workspace.json/': '' });

    const fatal = captureFatal(() => discoverFrom(root));

    expect(fatal.message).toBe(
      'The workspace file .stainlex/workspace.json cannot be read (EISDIR).',
    );
    expect(fatal.location.config).toBeNull();
  });

  it('a trailing comma in .stainlex/workspace.json raises one UserGeneratedFatalError at line 3', () => {
    const root = createTree({
      '.git/': '',
      '.stainlex/workspace.json': '{\n  "project": "acme",\n}\n',
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const raised = captureError(() => discoverFrom(root, {}, collector));

    expect(raised).toBeInstanceOf(PipelineStoppedException);
    expect(collector.list()).toHaveLength(1);
    const [fatal] = collector.list();
    expect(fatal).toMatchObject({
      code: 'UserGeneratedFatalError',
      severity: DiagnosticSeverity.fatal,
    });
    expect(fatal?.location.config).toMatchObject({
      file: '.stainlex/workspace.json',
      line: 3,
    });
  });

  it('.stainlex and .stainless in one directory: .stainlex wins with one Config/WorkspaceFileShadowed warning', () => {
    const root = createTree({
      '.git/': '',
      '.stainlex/workspace.json': JSON.stringify({ stainless_config: 'from-stainlex.yml' }),
      '.stainless/workspace.json': JSON.stringify({ stainless_config: 'from-stainless.yml' }),
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const workspace = discoverFrom(root, {}, collector);

    expect(workspace.configPath).toBe(`${toPosixPath(root)}/.stainlex/from-stainlex.yml`);
    expect(workspace.rootDirectory).toBe(toPosixPath(root));
    expect(workspace.workspaceFilePath).toBe(`${toPosixPath(root)}/.stainlex/workspace.json`);
    const shadowed = collector
      .list()
      .find((found) => found.code === 'Config/WorkspaceFileShadowed');
    expect(collector.list().map((found) => found.code)).toEqual([
      'Migration/LeftoverStainlessFile',
      'Config/WorkspaceFileShadowed',
    ]);
    expect(shadowed).toMatchObject({
      code: 'Config/WorkspaceFileShadowed',
      severity: DiagnosticSeverity.warning,
    });
    expect(shadowed?.message).toBe(
      '.stainlex/workspace.json and .stainless/workspace.json both exist; only .stainlex/workspace.json is read.',
    );
    expect(shadowed?.fix).toBe(
      'Delete .stainless/workspace.json, or merge it into .stainlex/workspace.json.',
    );
  });

  it('project: acme raises one Migration/HostedServiceKey note at the project key', () => {
    const root = createTree({
      '.git/': '',
      'stainlex.yml': '',
      '.stainlex/workspace.json': '{\n  "project": "acme"\n}\n',
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    discoverFrom(root, {}, collector);

    expect(collector.list()).toHaveLength(1);
    expect(collector.list()[0]).toMatchObject({
      code: 'Migration/HostedServiceKey',
      severity: DiagnosticSeverity.note,
      location: {
        config: {
          file: '.stainlex/workspace.json',
          line: 2,
          column: 3,
          keyPath: 'project',
        },
      },
    });
  });

  it('generator_version in .stainlex/workspace.json is read', () => {
    const root = createTree({
      '.git/': '',
      'stainlex.yml': '',
      '.stainlex/workspace.json': JSON.stringify({ generator_version: '1.2.3' }),
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const workspace = discoverFrom(root, {}, collector);

    expect(workspace.generatorVersion).toBe('1.2.3');
    expect(workspace.generatorVersionLocation).toEqual({
      file: '.stainlex/workspace.json',
      line: 1,
      column: 2,
      keyPath: 'generator_version',
    });
    expect(collector.list()).toEqual([]);
  });

  it('isVerbose true yields Config/DiscoveryStep notes with workspace-relative paths; false yields none', () => {
    const root = createTree({
      '.git/': '',
      '.stainlex/workspace.json': JSON.stringify({ stainless_config: '../conf/a.yml' }),
      'conf/a.yml': '',
      'conf/b.yml': '',
    });
    const plainRoot = createTree({ '.git/': '', 'stainlex.yml': '' });
    const messagesOf = (collector: DiagnosticCollector): readonly string[] =>
      collector.list().map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`);
    const verboseWorkspace = new DiagnosticCollector(diagnosticCatalogue);
    const verboseFlag = new DiagnosticCollector(diagnosticCatalogue);
    const verboseFallback = new DiagnosticCollector(diagnosticCatalogue);
    const quiet = new DiagnosticCollector(diagnosticCatalogue);

    discoverFrom(root, { isVerbose: true }, verboseWorkspace);
    discoverFrom(root, { isVerbose: true, configOverride: 'conf/b.yml' }, verboseFlag);
    discoverFrom(plainRoot, { isVerbose: true }, verboseFallback);
    discoverFrom(root, {}, quiet);

    expect(messagesOf(verboseWorkspace)).toEqual([
      "Config/DiscoveryStep: The config file conf/a.yml was found by the workspace file's stainless_config.",
    ]);
    expect(messagesOf(verboseFlag)).toEqual([
      'Config/DiscoveryStep: The config file conf/b.yml was found by --config.',
    ]);
    expect(messagesOf(verboseFallback)).toEqual([
      'Config/DiscoveryStep: The config file stainlex.yml was found by the current-directory stainlex.yml.',
    ]);
    expect(quiet.list()).toEqual([]);
  });

  it('raises UserGeneratedFatalError, located in the file, for a workspace file that is YAML but not JSON', () => {
    const root = createTree({
      '.git/': '',
      '.stainlex/workspace.json': '{\n  "project": oops\n}\n',
    });

    const fatal = captureFatal(() => discoverFrom(root));

    expect(fatal.location.config).toMatchObject({
      file: '.stainlex/workspace.json',
    });
    expect(fatal.message).toContain('not well-formed JSON');
  });
});

describe('WorkspaceDiscoveryService output path guard', () => {
  /**
   * Builds a project whose `.stainlex/workspace.json` names one TypeScript output path, with the
   * spec under `api/`.
   *
   * @param outputPath - the `output_path` as written, relative to `.stainlex/`.
   * @returns the project root.
   */
  function createProject(outputPath: string): string {
    return createTree({
      '.git/': '',
      'stainlex.yml': '',
      'api/openapi.yml': '',
      '.stainlex/workspace.json': JSON.stringify({
        openapi_spec: '../api/openapi.yml',
        stainless_config: '../stainlex.yml',
        targets: { typescript: { output_path: outputPath } },
      }),
    });
  }

  it('lets an output path inside the current directory and the home directory through', () => {
    const root = createProject('../sdks/typescript');

    expect(discoverFrom(root).targetOutputPaths).toEqual([
      { target: 'typescript', outputPath: `${toPosixPath(root)}/sdks/typescript` },
    ]);
  });

  it.each([
    ["'.', the workspace file's own directory", '.', 'api', "the workspace file's directory"],
    ["'..', the project holding the workspace file", '..', 'api', 'the current directory'],
    ['the directory holding the spec', '../api', '', 'the spec'],
    ['the current directory', '../sdks/typescript', 'sdks/typescript', 'the current directory'],
    ['a parent written with a detour', '../api/../../', '', 'the current directory'],
  ])('refuses %s with exit 2', (_label, outputPath, startDirectory, overlapped) => {
    const root = createProject(outputPath);
    mkdirSync(join(root, ...startDirectory.split('/')), { recursive: true });

    const raised = captureError(() => discoverFrom(join(root, ...startDirectory.split('/'))));

    expect(raised).toBeInstanceOf(OutputPathOverlapException);
    expect(raised).toMatchObject({ code: 'outputPathOverlap', exitCode: 2, target: 'typescript' });
    expect(raised.message).toContain(`is or contains ${overlapped}`);
    expect(raised.message).toContain('empty or new directory');
  });

  it.each([
    ['the home directory', toPosixPath(homedir())],
    ['a filesystem root', toPosixPath(parse(tmpdir()).root)],
  ])('refuses %s', (overlapped, outputPath) => {
    const root = createProject(outputPath);

    expect(captureError(() => discoverFrom(root)).message).toContain(
      `is or contains ${overlapped}`,
    );
  });

  it('refuses with exit 2, not an internal fault, when a real path cannot be resolved', () => {
    const root = createProject('../sdks/typescript');
    const refusal = Object.assign(new Error('EACCES: permission denied, realpath'), {
      code: 'EACCES',
    });
    vi.spyOn(realpathSync, 'native').mockImplementation(() => {
      throw refusal;
    });

    try {
      const raised = captureError(() => discoverFrom(root));

      expect(raised).toBeInstanceOf(OutputPathOverlapException);
      expect(raised).toMatchObject({ exitCode: 2, target: 'typescript' });
      expect(raised.message).toContain('cannot be checked against');
      expect(raised.message).toContain('EACCES');
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('compares real paths, so a link to the project is refused', () => {
    const root = createProject('../link-to-project');
    symlinkSync(root, join(root, 'link-to-project'), 'junction');

    expect(captureError(() => discoverFrom(root))).toBeInstanceOf(OutputPathOverlapException);
  });

  it.runIf(process.platform === 'win32')('ignores case on Windows', () => {
    const root = createProject('../sdk');
    const outputPath = `${toPosixPath(root).toUpperCase()}/API`;
    writeFileSync(
      join(root, '.stainlex', 'workspace.json'),
      JSON.stringify({
        openapi_spec: '../api/openapi.yml',
        stainless_config: '../stainlex.yml',
        targets: { typescript: { output_path: outputPath } },
      }),
    );

    expect(captureError(() => discoverFrom(root)).message).toContain('is or contains the spec');
  });

  it('lists the candidate files lint --watch watches before a run: the named and fallback inputs and every workspace file name up to .git', () => {
    const root = createTree({ '.git/': '', 'project/acme.stainless.yml': '', 'project/sub/': '' });
    const start = join(root, 'project');
    const toPosix = (path: string): string => path.split(sep).join('/');
    const inStart = (name: string): string => toPosix(join(start, name));

    const candidates = discovery.listCandidatePaths({
      startDirectory: start,
      configOverride: 'conf/stainless.yml',
      specOverrides: ['api/spec.yml'],
      isVerbose: false,
    });

    expect(candidates).toEqual([
      inStart('conf/stainless.yml'),
      inStart('api/spec.yml'),
      inStart('openapi.yml'),
      inStart('openapi.json'),
      inStart('stainlex.yml'),
      inStart('stainless.yml'),
      inStart('acme.stainless.yml'),
      ...['.stainlex/workspace.json', '.stainless/workspace.json', 'stainless-workspace.json'].map(
        (name) => inStart(name),
      ),
      ...['.stainlex/workspace.json', '.stainless/workspace.json', 'stainless-workspace.json'].map(
        (name) => toPosix(join(root, name)),
      ),
    ]);
  });
});
