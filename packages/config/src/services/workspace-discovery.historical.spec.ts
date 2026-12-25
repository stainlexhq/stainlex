import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';
import { ConfigDiscoveryStep } from '../enums/config-discovery-step.enum.js';
import type { IWorkspace } from '../interfaces/i-workspace.js';

const discovery = createConfigModule(
  createSourcePositionsModule().yamlSourceService,
).workspaceDiscoveryService;
const temporaryRoots: string[] = [];

/** Builds a throwaway project (with a `.git` marker) holding the files. */
function createProject(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-discovery-historical-'));
  temporaryRoots.push(root);
  mkdirSync(join(root, '.git'));
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(root, ...relativePath.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return root;
}

/** Runs discovery in `root` as a historical or working-tree build, returning the workspace and findings. */
function discoverIn(
  root: string,
  isHistoricalRevision: boolean,
  configOverride: string | null = null,
): { workspace: IWorkspace; collector: DiagnosticCollector } {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const workspace = discovery.discover(
    {
      startDirectory: root,
      configOverride,
      specOverrides: [],
      isVerbose: false,
      isHistoricalRevision,
    },
    collector,
  );
  return { workspace, collector };
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('WorkspaceDiscoveryService historical revisions (M19 design §2.2)', () => {
  it('builds a pre-migration base revision from stainless.yml', () => {
    const root = createProject({ 'stainless.yml': '' });

    const { workspace, collector } = discoverIn(root, true);

    expect(workspace.configPath.endsWith('/stainless.yml')).toBe(true);
    expect(workspace.discoveryStep).toBe(ConfigDiscoveryStep.historicalStainlessConfig);
    expect(collector.list()).toEqual([]);
  });

  it('builds a pre-migration base revision from the one *.stainless.yml', () => {
    const root = createProject({ 'acme.stainless.yml': '' });

    const { workspace, collector } = discoverIn(root, true);

    expect(workspace.configPath.endsWith('/acme.stainless.yml')).toBe(true);
    expect(workspace.discoveryStep).toBe(ConfigDiscoveryStep.historicalStainlessConfig);
    expect(collector.list()).toEqual([]);
  });

  it.each(['.stainless/workspace.json', 'stainless-workspace.json'])(
    'reads the %s of a pre-migration revision, with no diagnostic',
    (workspaceFileName) => {
      const root = createProject({
        [workspaceFileName]: '{"stainless_config":"conf/api.stainless.yml"}',
        'conf/api.stainless.yml': '',
      });

      const { workspace, collector } = discoverIn(root, true);

      expect(workspace.configPath.endsWith('/conf/api.stainless.yml')).toBe(true);
      expect(collector.list()).toEqual([]);
    },
  );

  it.each([
    ['api/stainlex.yml', 'api/stainless.yml'],
    ['acme.stainlex.yml', 'acme.stainless.yml'],
    ['stainlex.yml', 'openapi.stainless.yml'],
    ['api/stainlex.yml', 'api/openapi.stainless.yml'],
    ['stainless/stainlex.yml', 'stainless/stainless.yml'],
  ])(
    'reads --config %s as the %s of a pre-migration revision',
    (configOverride, preMigrationName) => {
      const root = createProject({ [preMigrationName]: '' });

      const { workspace, collector } = discoverIn(root, true, configOverride);

      expect(workspace.configPath.endsWith(`/${preMigrationName}`)).toBe(true);
      expect(collector.list()).toEqual([]);
    },
  );

  it('finds the config of a pre-migration stainless/ folder', () => {
    const root = createProject({
      'stainless/stainless.yml': '',
      'stainless/workspace.json': '{"openapi_spec":"../openapi.yml"}',
    });

    const { workspace, collector } = discoverIn(root, true);

    expect(workspace.configPath.endsWith('/stainless/stainless.yml')).toBe(true);
    expect(collector.list()).toEqual([]);
  });

  it('never picks one of several configs for a --config that names none of them', () => {
    const root = createProject({ 'alpha.stainless.yml': '', 'beta.stainless.yml': '' });

    expect(() => discoverIn(root, true, 'stainlex.yml')).toThrow(PipelineStoppedException);
  });

  it('takes stainlex.yml when the revision is after the migration, with no leftover finding', () => {
    const root = createProject({ 'stainlex.yml': '', 'stainless.yml': '' });

    const { workspace, collector } = discoverIn(root, true);

    expect(workspace.discoveryStep).toBe(ConfigDiscoveryStep.currentDirectoryStainlexYml);
    expect(collector.list()).toEqual([]);
  });

  it('a working-tree build never takes the fallback', () => {
    const root = createProject({ 'stainless.yml': '' });

    expect(() => discoverIn(root, false)).toThrow();
  });
});
