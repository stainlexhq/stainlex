import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { afterAll, describe, expect, it } from 'vitest';

import {
  createScriptedRepository,
  git,
  snapshotTree,
  writeFiles,
} from './import-working-tree.spec-support.js';
import {
  applyStainlessImport,
  importPlanApplyService,
  planStainlessImport,
  stainlessImporter,
} from './stainless-importer.spec-support.js';
import { ImportDetectionService } from './import-detection.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainless-config-importer-resume-'));
const stainlessModeline =
  '# yaml-language-server: $schema=https://app.stainless.com/config.schema.json';
const stainlexModeline =
  '# yaml-language-server: $schema=https://stainlex.dev/schema/stainlex.json';
const config = `${stainlessModeline}\norganization:\n  name: acme\n`;
const importedConfig = `${stainlexModeline}\norganization:\n  name: acme\n`;
const workspaceFile = '{\n  "stainless_config": "../stainless.yml"\n}\n';
const importedWorkspaceFile = '{\n  "stainless_config": "../stainlex.yml"\n}\n';
let repositoryCount = 0;

/** A committed Stainless repository with a config and a dot-folder workspace file. */
function stainlessRepository(): string {
  repositoryCount += 1;
  return createScriptedRepository(resolve(scratchDirectory, `repo-${String(repositoryCount)}`), [
    ['stainless.yml', config],
    ['.stainless/workspace.json', workspaceFile],
  ]);
}

describe('StainlessConfigImporter, with stainlex.yml present', () => {
  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('finishes a half-done import', async () => {
    const root = stainlessRepository();
    writeFiles(root, [
      ['stainlex.yml', importedConfig],
      ['.stainlex/workspace.json', importedWorkspaceFile],
    ]);

    const { plan, collector } = await applyStainlessImport(root);

    expect(collector.list()).toEqual([]);
    expect(plan.configText).toBeNull();
    expect(readFileSync(join(root, 'stainlex.yml'), 'utf8')).toBe(importedConfig);
    expect(git(root, 'status', '--porcelain', '--untracked-files=all').split('\n')).toEqual([
      'RM .stainless/workspace.json -> .stainlex/workspace.json',
      'RM stainless.yml -> stainlex.yml',
      '?? .stainlex/.gitignore',
    ]);
  });

  it('refuses a diverged stainlex.yml', async () => {
    const root = stainlessRepository();
    writeFiles(root, [['stainlex.yml', `${importedConfig}# edited after the first run\n`]]);
    const treeBefore = snapshotTree(root);

    const { plan, collector } = await planStainlessImport(root);
    await importPlanApplyService.apply({
      startDirectory: root,
      plan,
      isDirtyAllowed: false,
      collector,
    });

    expect(collector.list().map((finding) => `${finding.severity} ${finding.code}`)).toEqual([
      `${DiagnosticSeverity.error} Migration/LeftoverStainlessFile`,
    ]);
    expect(collector.list()[0]?.message).toContain('stainlex.yml');
    expect(plan.configText).toBeNull();
    expect(plan.fileChanges).toEqual([]);
    expect(plan.workspaceFile).toBeNull();
    expect(snapshotTree(root)).toEqual(treeBefore);
  });

  it('finishes a run stopped after it moved the config', async () => {
    const root = stainlessRepository();
    git(root, 'mv', 'stainless.yml', 'stainlex.yml');
    writeFiles(root, [['stainlex.yml', importedConfig]]);

    const { plan, collector } = await applyStainlessImport(root);

    expect(collector.list()).toEqual([]);
    expect(plan.configPath).toBe(join(root, 'stainlex.yml'));
    expect(readFileSync(join(root, '.stainlex/workspace.json'), 'utf8')).toBe(
      importedWorkspaceFile,
    );
    expect(stainlessImporter.detect({ startDirectory: root })).toBeNull();
  });

  it('changes nothing on a second init', async () => {
    const root = stainlessRepository();
    await applyStainlessImport(root);
    const detection = new ImportDetectionService([stainlessImporter]);

    expect(
      detection.detect(
        { startDirectory: root, from: null, isStainlexConfigPresent: true },
        new DiagnosticCollector(diagnosticCatalogue),
      ),
    ).toBeNull();
  });
});
