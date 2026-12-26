import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';
import { ConfigDiscoveryStep } from '../enums/config-discovery-step.enum.js';
import { ConfigFileMovedException } from '../exceptions/config-file-moved.exception.js';
import { ConfigFileNotFoundException } from '../exceptions/config-file-not-found.exception.js';
import type { IWorkspace } from '../interfaces/i-workspace.js';

const discovery = createConfigModule(
  createSourcePositionsModule().yamlSourceService,
).workspaceDiscoveryService;
const temporaryRoots: string[] = [];

/** Builds a throwaway project (with a `.git` marker, so no search leaves it) holding the files. */
function createProject(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-discovery-migration-'));
  temporaryRoots.push(root);
  mkdirSync(join(root, '.git'));
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(root, ...relativePath.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return root;
}

/** Runs discovery in `root`; `configOverride` is the `--config` value. */
function discoverIn(
  root: string,
  collector: DiagnosticCollector,
  configOverride: string | null = null,
): IWorkspace {
  return discovery.discover(
    { startDirectory: root, configOverride, specOverrides: [], isVerbose: false },
    collector,
  );
}

/** Runs a discovery that must stop, and returns what it recorded and threw. */
function discoverUntilStopped(
  root: string,
  configOverride: string | null = null,
): { thrown: unknown; diagnostics: IDiagnostic[] } {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  try {
    discoverIn(root, collector, configOverride);
  } catch (error) {
    return { thrown: error, diagnostics: [...collector.list()] };
  }
  throw new Error('discovery did not stop');
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('WorkspaceDiscoveryService working-tree discovery (M19 design §2.2, §2.3)', () => {
  it('reads --config whatever its name, with no diagnostic for a stainlex name', () => {
    const root = createProject({ 'acme.stainlex.yml': '' });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const workspace = discoverIn(root, collector, 'acme.stainlex.yml');

    expect(workspace.configPath.endsWith('/acme.stainlex.yml')).toBe(true);
    expect(workspace.discoveryStep).toBe(ConfigDiscoveryStep.configFlag);
    expect(collector.list()).toEqual([]);
  });

  it('reads the workspace file stainless_config in .stainlex/workspace.json', () => {
    const root = createProject({
      '.stainlex/workspace.json': '{"stainless_config":"../config/api.stainlex.yml"}',
      'config/api.stainlex.yml': '',
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const workspace = discoverIn(root, collector);

    expect(workspace.configPath.endsWith('/config/api.stainlex.yml')).toBe(true);
    expect(workspace.discoveryStep).toBe(ConfigDiscoveryStep.workspaceStainlessConfig);
    expect(collector.list()).toEqual([]);
  });

  it('reads stainlex.yml in the current directory', () => {
    const root = createProject({ 'stainlex.yml': '' });

    const workspace = discoverIn(root, new DiagnosticCollector(diagnosticCatalogue));

    expect(workspace.discoveryStep).toBe(ConfigDiscoveryStep.currentDirectoryStainlexYml);
  });

  it('stops with Migration/NotMigrated when only stainless.yml exists', () => {
    const { thrown, diagnostics } = discoverUntilStopped(createProject({ 'stainless.yml': '' }));

    expect(thrown).toBeInstanceOf(PipelineStoppedException);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: 'Migration/NotMigrated',
      severity: DiagnosticSeverity.fatal,
    });
    expect(diagnostics[0]?.message).toContain('stainless.yml');
    expect(diagnostics[0]?.message).toContain('no stainlex.yml');
    // `diff`, `preview` and `workspace status` print the message only, so it holds the command.
    expect(diagnostics[0]?.message).toContain('Run `stainlex init`');
    expect(diagnostics[0]?.fix).toContain('Run `stainlex init`');
    expect(diagnostics[0]?.fix).toContain('--config stainless.yml');
    expect(diagnostics[0]?.fix).toContain('config_path');
    expect(diagnostics[0]?.detail).toBe('stainless.yml');
  });

  it('stops with Migration/NotMigrated for a .stainless/workspace.json', () => {
    const { diagnostics } = discoverUntilStopped(
      createProject({ '.stainless/workspace.json': '{"stainless_config":"../stainless.yml"}' }),
    );

    expect(diagnostics[0]).toMatchObject({
      code: 'Migration/NotMigrated',
      severity: DiagnosticSeverity.fatal,
      detail: '.stainless/workspace.json',
    });
    expect(diagnostics[0]?.fix).toContain('--config <path to your Stainless config>');
  });

  it('reads the spec and output paths of the Stainless workspace file beside --config stainless.yml', () => {
    const root = createProject({
      'stainless.yml': '',
      '.stainless/workspace.json':
        '{"openapi_spec":"../api/spec.yml","targets":{"python":{"output_path":"../out"}}}',
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const workspace = discoverIn(root, collector, 'stainless.yml');

    expect(workspace.specPaths.map((path) => path.endsWith('/api/spec.yml'))).toEqual([true]);
    expect(workspace.targetOutputPaths.map(({ target }) => target)).toEqual(['python']);
    expect(collector.list().map(({ code }) => code)).toEqual(['Migration/NotMigrated']);
  });

  it('raises no leftover for the Stainless workspace file of an unmigrated parent project', () => {
    const root = createProject({
      '.stainless/workspace.json': '{}',
      'nested/.stainlex/workspace.json': '{"stainless_config":"../stainlex.yml"}',
      'nested/stainlex.yml': '',
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    discoverIn(join(root, 'nested'), collector);

    expect(collector.list()).toEqual([]);
  });

  it('raises Migration/LeftoverStainlessFile beside stainlex.yml', () => {
    const root = createProject({ 'stainlex.yml': '', 'stainless.yml': '' });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const workspace = discoverIn(root, collector);

    expect(workspace.discoveryStep).toBe(ConfigDiscoveryStep.currentDirectoryStainlexYml);
    expect(collector.list()).toHaveLength(1);
    expect(collector.list()[0]).toMatchObject({
      code: 'Migration/LeftoverStainlessFile',
      severity: DiagnosticSeverity.error,
      detail: 'stainless.yml',
    });
    expect(collector.list()[0]?.fix).toContain('stainlex init');
  });

  it('warns Migration/NotMigrated for --config stainless.yml', () => {
    const root = createProject({ 'stainless.yml': '' });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const workspace = discoverIn(root, collector, 'stainless.yml');

    expect(workspace.configPath.endsWith('/stainless.yml')).toBe(true);
    expect(collector.list()).toHaveLength(1);
    expect(collector.list()[0]).toMatchObject({
      code: 'Migration/NotMigrated',
      severity: DiagnosticSeverity.warning,
    });
    expect(collector.list()[0]?.fix).toContain('Run `stainlex init`');
  });

  it.each([
    ['api/stainless.yml', 'stainlex init --config api/stainless.yml'],
    ['api/stainless/stainless.yml', 'stainlex init --config api/stainless/stainless.yml'],
    ['stainless/stainless.yml', 'stainlex init'],
    ['acme.stainless.yml', 'stainlex init'],
  ])('names the command that moves --config %s, wherever the config sits', (config, command) => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    discoverIn(createProject({ [config]: '' }), collector, config);

    const [diagnostic] = collector.list();
    expect(diagnostic?.message).toContain(`Run \`${command}\``);
    expect(diagnostic?.fix).toContain(`Run \`${command}\``);
  });

  it('names a plain init when the Stainless workspace file here points at the config', () => {
    const root = createProject({
      '.stainless/workspace.json': '{"stainless_config":"../api/stainless.yml"}',
      'api/stainless.yml': '',
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    discoverIn(root, collector, 'api/stainless.yml');

    expect(collector.list()[0]?.message).toContain('Run `stainlex init` ');
  });

  it.each([
    ['stainless.yml', 'stainlex.yml', 'stainlex.yml'],
    ['./api/stainless.yml', 'api/stainlex.yml', './api/stainlex.yml'],
    ['openapi.stainless.yml', 'stainlex.yml', 'stainlex.yml'],
    ['alpha.stainless.yml', 'alpha.stainlex.yml', 'alpha.stainlex.yml'],
  ])('says where --config %s went, and warns of nothing', (named, moved, option) => {
    const { thrown, diagnostics } = discoverUntilStopped(createProject({ [moved]: '' }), named);

    expect(diagnostics).toEqual([]);
    expect(thrown).toBeInstanceOf(ConfigFileMovedException);
    expect((thrown as ConfigFileMovedException).message).toContain(`\`--config ${option}\``);
    expect((thrown as ConfigFileMovedException).message).not.toContain('init');
  });

  it('says how to repoint a workspace file whose config moved', () => {
    const { thrown, diagnostics } = discoverUntilStopped(
      createProject({
        '.stainlex/workspace.json': '{"stainless_config":"../api/stainless.yml"}',
        'api/stainlex.yml': '',
      }),
    );

    expect(diagnostics).toEqual([]);
    expect((thrown as ConfigFileMovedException).message).toContain('`../api/stainlex.yml`');
  });

  it('does not say it read a --config stainless.yml that is not there', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    discoverIn(createProject({ 'openapi.yml': '' }), collector, 'stainless.yml');

    expect(collector.list()).toEqual([]);
  });

  it('warns Migration/NotMigrated once for a workspace pointer at stainless.yml, and no leftover', () => {
    const root = createProject({
      '.stainlex/workspace.json': '{"stainless_config":"../stainless.yml"}',
      'stainless.yml': '',
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    discoverIn(root, collector);

    expect(collector.list().map((diagnostic) => diagnostic.code)).toEqual([
      'Migration/NotMigrated',
    ]);
  });

  it('stops with ConfigFileNotFoundException naming stainlex.yml and stainlex init when nothing is there', () => {
    const { thrown } = discoverUntilStopped(createProject({ 'openapi.yml': '' }));

    expect(thrown).toBeInstanceOf(ConfigFileNotFoundException);
    expect((thrown as ConfigFileNotFoundException).message).toContain('stainlex.yml');
    expect((thrown as ConfigFileNotFoundException).message).toContain('stainlex init');
  });

  it('lists *.stainlex.yml in the not-found message', () => {
    const { thrown } = discoverUntilStopped(
      createProject({ 'a.stainlex.yml': '', 'b.stainlex.yml': '' }),
    );

    expect((thrown as ConfigFileNotFoundException).message).toContain('a.stainlex.yml');
    expect((thrown as ConfigFileNotFoundException).message).toContain('b.stainlex.yml');
    expect((thrown as ConfigFileNotFoundException).message).toContain('--config');
  });
});
