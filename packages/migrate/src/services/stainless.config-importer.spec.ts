import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import { hostedStainlessIdentifiers } from '@stainlex/repo';
import { afterAll, describe, expect, it } from 'vitest';

import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import { createScriptedRepository, git, writeFiles } from './import-working-tree.spec-support.js';
import {
  applyStainlessImport,
  planStainlessImport,
  stainlessImporter,
} from './stainless-importer.spec-support.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainless-config-importer-'));
const everyKeyText = readFileSync(
  new URL('../../../../test/fixtures/config/every-key/stainless.yml', import.meta.url),
  'utf8',
);
const stainlessModeline =
  '# yaml-language-server: $schema=https://app.stainless.com/config.schema.json';
const stainlexModeline =
  '# yaml-language-server: $schema=https://stainlex.dev/schema/stainlex.json';
const config = `${stainlessModeline}\norganization:\n  name: acme\n`;
const importedConfig = `${stainlexModeline}\norganization:\n  name: acme\n`;
let repositoryCount = 0;

/** A committed repository holding the files, in its own scratch directory. */
function repository(files: ReadonlyArray<[string, string]>): string {
  repositoryCount += 1;
  return createScriptedRepository(
    resolve(scratchDirectory, `repo-${String(repositoryCount)}`),
    files,
  );
}

/** The plan's file changes, each as `<kind> <from> -> <to>` relative to the root. */
function describeChanges(root: string, plan: IImportPlan): readonly string[] {
  const shown = (path: string | null): string =>
    path === null ? '' : path.slice(root.length + 1).replaceAll('\\', '/');
  return plan.fileChanges.map((change) =>
    change.kind === ImportFileChangeKind.remove
      ? `remove ${shown(change.path)}`
      : `${change.kind} ${shown(change.path)} -> ${shown(change.destination)}`,
  );
}

/** The codes of the findings, each with its severity. */
function listFindings(collector: DiagnosticCollector): readonly string[] {
  return collector.list().map((finding) => `${finding.severity} ${finding.code}`);
}

describe('StainlessConfigImporter', () => {
  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('keeps every byte but the modeline and the node rename', async () => {
    const root = repository([['stainless.yml', everyKeyText]]);

    const { plan } = await planStainlessImport(root);

    const [, ...everyKeyBody] = everyKeyText.split('\n');
    expect(plan.configPath).toBe(join(root, 'stainlex.yml'));
    expect(plan.configText).toBe([stainlexModeline, ...everyKeyBody].join('\n'));
    expect(describeChanges(root, plan)).toEqual(['move stainless.yml -> stainlex.yml']);
    expect(plan.fileChanges[0]?.text).toBe(plan.configText);
    expect(plan.workspaceFile).toBeNull();
  });

  it('renames targets.node to targets.typescript and reports the dropped edition', async () => {
    const root = repository([
      [
        'stainless.yml',
        'organization:\n  name: acme\ntargets:\n  node:\n    edition: node.2025-10-08\n    package_name: acme\n',
      ],
    ]);

    const { plan, collector } = await planStainlessImport(root);

    expect(plan.configText).toBe(
      `${stainlexModeline}\norganization:\n  name: acme\ntargets:\n  typescript:\n    package_name: acme\n`,
    );
    expect(listFindings(collector)).toEqual([`${DiagnosticSeverity.note} Import/NotImported`]);
    expect(collector.list()[0]?.message).toContain('node.2025-10-08');
  });

  it('replaces the Stainless modeline behind a byte-order mark and keeps the mark', async () => {
    const root = repository([['stainless.yml', `\uFEFF${config}`]]);

    const { plan } = await planStainlessImport(root);

    expect(plan.configText).toBe(`\uFEFF${importedConfig}`);
  });

  it('renames on a CRLF config and keeps CRLF', async () => {
    const root = repository([
      [
        'stainless.yml',
        `${stainlessModeline}\r\ntargets:\r\n  node:\r\n    package_name: acme\r\n`,
      ],
    ]);

    const { plan } = await planStainlessImport(root);

    expect(plan.configText).toBe(
      `${stainlexModeline}\r\ntargets:\r\n  typescript:\r\n    package_name: acme\r\n`,
    );
  });

  it('keeps every line ending of a mixed file and leaves targets.node with a Warning', async () => {
    const mixed = `${stainlessModeline}\r\ntargets:\n  node:\r\n    package_name: acme\n`;
    const root = repository([['stainless.yml', mixed]]);

    const { plan, collector } = await planStainlessImport(root);

    expect(plan.configText).toBe(
      `${stainlexModeline}\r\ntargets:\n  node:\r\n    package_name: acme\n`,
    );
    expect(listFindings(collector)).toEqual([
      `${DiagnosticSeverity.warning} Import/PartialMapping`,
    ]);
  });

  it('imports one per-project config as stainlex.yml', async () => {
    const root = repository([['openapi.stainless.yml', config]]);

    const { plan } = await planStainlessImport(root);

    expect(plan.configPath).toBe(join(root, 'stainlex.yml'));
    expect(plan.configText).toBe(importedConfig);
    expect(describeChanges(root, plan)).toEqual(['move openapi.stainless.yml -> stainlex.yml']);
  });

  it('imports two per-project configs under their own names and asks for one to be named', async () => {
    const root = repository([
      ['alpha.stainless.yml', config],
      ['beta.stainless.yml', config],
    ]);

    const { plan } = await planStainlessImport(root);

    expect(describeChanges(root, plan)).toEqual([
      'move alpha.stainless.yml -> alpha.stainlex.yml',
      'move beta.stainless.yml -> beta.stainlex.yml',
    ]);
    expect(plan.workspaceFile).toBeNull();
    expect(plan.checklist[0]).toEqual({
      location: 'alpha.stainlex.yml, beta.stainlex.yml',
      action: expect.stringContaining('--config') as string,
    });
  });

  it('moves .stainless/workspace.json, drops project and repoints stainless_config', async () => {
    const root = repository([
      ['stainless.yml', config],
      [
        '.stainless/workspace.json',
        '{\n  "project": "acme",\n  "openapi_spec": "../openapi.yml",\n  "stainless_config": "../stainless.yml",\n  "targets": { "typescript": { "output_path": "../sdk" } }\n}\n',
      ],
    ]);

    const { plan, collector } = await planStainlessImport(root);

    expect(plan.workspaceFilePath).toBe(join(root, '.stainlex', 'workspace.json'));
    expect(JSON.parse(plan.workspaceFile ?? '')).toEqual({
      openapi_spec: '../openapi.yml',
      stainless_config: '../stainlex.yml',
      targets: { typescript: { output_path: '../sdk' } },
    });
    expect(describeChanges(root, plan)).toEqual([
      'move stainless.yml -> stainlex.yml',
      'move .stainless/workspace.json -> .stainlex/workspace.json',
    ]);
    expect(listFindings(collector)).toEqual([`${DiagnosticSeverity.note} Import/NotImported`]);
    expect(collector.list()[0]?.message).toContain('"acme"');
  });

  it('moves the legacy stainless-workspace.json, re-basing its paths and adding stainless_config', async () => {
    const root = repository([
      ['stainless.yml', config],
      ['stainless-workspace.json', '{\n  "openapi_spec": "openapi.yml"\n}\n'],
    ]);

    const { plan } = await planStainlessImport(root);

    expect(plan.workspaceFile).toBe(
      '{\n  "openapi_spec": "../openapi.yml",\n  "stainless_config": "../stainlex.yml"\n}\n',
    );
    expect(describeChanges(root, plan)).toEqual([
      'move stainless.yml -> stainlex.yml',
      'move stainless-workspace.json -> .stainlex/workspace.json',
    ]);
  });

  it('repoints the stainless/ folder: stainless/workspace.json moves to the project root', async () => {
    const root = repository([
      ['stainless/stainless.yml', config],
      ['stainless/openapi.yml', 'openapi: 3.1.0\n'],
      [
        'stainless/workspace.json',
        '{\n  "openapi_spec": "openapi.yml",\n  "stainless_config": "stainless.yml"\n}\n',
      ],
    ]);

    const { plan } = await planStainlessImport(root);

    expect(plan.configPath).toBe(join(root, 'stainless', 'stainlex.yml'));
    expect(plan.workspaceFile).toBe(
      '{\n  "openapi_spec": "../stainless/openapi.yml",\n  "stainless_config": "../stainless/stainlex.yml"\n}\n',
    );
    expect(describeChanges(root, plan)).toEqual([
      'move stainless/stainless.yml -> stainless/stainlex.yml',
      'move stainless/workspace.json -> .stainlex/workspace.json',
    ]);
  });

  it('writes a workspace pointer for the stainless/ folder when it has no workspace file', async () => {
    const root = repository([['stainless/stainless.yml', config]]);

    const { plan } = await planStainlessImport(root);

    expect(plan.workspaceFilePath).toBe(join(root, '.stainlex', 'workspace.json'));
    expect(plan.workspaceFile).toBe('{\n  "stainless_config": "../stainless/stainlex.yml"\n}\n');
    expect(describeChanges(root, plan)).toEqual([
      'move stainless/stainless.yml -> stainless/stainlex.yml',
    ]);
  });

  it('repoints an existing .stainlex/workspace.json that names stainless.yml', async () => {
    const root = repository([
      ['stainless.yml', config],
      [
        '.stainlex/workspace.json',
        '{\n  "openapi_spec": "../openapi.yml",\n  "stainless_config": "../stainless.yml"\n}\n',
      ],
    ]);

    const { plan } = await applyStainlessImport(root);

    expect(plan.workspaceFilePath).toBe(join(root, '.stainlex', 'workspace.json'));
    expect(describeChanges(root, plan)).toEqual(['move stainless.yml -> stainlex.yml']);
    expect(readFileSync(join(root, '.stainlex', 'workspace.json'), 'utf8')).toBe(
      '{\n  "openapi_spec": "../openapi.yml",\n  "stainless_config": "../stainlex.yml"\n}\n',
    );
  });

  it('leaves an existing .stainlex/workspace.json alone when it names no moved config', async () => {
    const root = repository([
      ['stainless.yml', config],
      ['acme.yml', importedConfig],
      ['.stainlex/workspace.json', '{"stainless_config": "../acme.yml"}\n'],
    ]);

    const { plan } = await planStainlessImport(root);

    expect(plan.configPath).toBe(join(root, 'acme.yml'));
    expect(plan.workspaceFile).toBeNull();
    expect(describeChanges(root, plan)).toEqual(['move stainless.yml -> stainlex.yml']);
  });

  it('reports a stainless_config that is not a path before replacing it', async () => {
    const root = repository([
      ['stainless.yml', config],
      ['.stainless/workspace.json', '{\n  "stainless_config": 5\n}\n'],
    ]);

    const { plan, collector } = await planStainlessImport(root);

    expect(plan.workspaceFile).toBe('{\n  "stainless_config": "../stainlex.yml"\n}\n');
    expect(listFindings(collector)).toEqual([`${DiagnosticSeverity.note} Import/NotImported`]);
    expect(collector.list()[0]?.message).toContain('stainless_config (5)');
  });

  it('moves only the workspace file of a stainlex 0.3.0 init', async () => {
    const root = repository([
      ['stainlex.yml', importedConfig],
      ['.stainless/workspace.json', '{\n  "stainless_config": "../stainlex.yml"\n}\n'],
    ]);

    const { plan } = await planStainlessImport(root);

    expect(plan.configPath).toBe(join(root, 'stainlex.yml'));
    expect(plan.configText).toBeNull();
    expect(plan.workspaceFile).toBe('{\n  "stainless_config": "../stainlex.yml"\n}\n');
    expect(describeChanges(root, plan)).toEqual([
      'move .stainless/workspace.json -> .stainlex/workspace.json',
    ]);
  });

  it('lists each workflow step using the upload action and each line naming stainless.yml', async () => {
    const root = repository([
      ['stainless.yml', config],
      [
        '.github/workflows/upload.yml',
        'jobs:\n  upload:\n    steps:\n      - uses: actions/checkout@v4\n      - uses: stainless-api/upload-openapi-spec-action@main\n        with:\n          config_path: stainless.yml\n',
      ],
      ['scripts/lint.sh', '#!/bin/sh\nstainlex lint --config stainless.yml\n'],
    ]);

    const { plan } = await planStainlessImport(root);

    expect(plan.checklist.map((item) => item.location)).toEqual([
      '.github/workflows/upload.yml:5',
      '.github/workflows/upload.yml:7',
      'scripts/lint.sh:2',
      'repository settings: secrets and variables',
      'repository branches',
      'GitHub App installations',
    ]);
    expect(plan.checklist[0]?.action).toContain('stainlex action');
  });

  it('writes no hosted name into any file it plans', async () => {
    const root = repository([
      ['stainless.yml', everyKeyText],
      ['.stainless/workspace.json', '{\n  "project": "acme-sdks"\n}\n'],
    ]);

    const { plan } = await planStainlessImport(root);

    const writtenTexts = [
      plan.configText ?? '',
      plan.workspaceFile ?? '',
      ...plan.fileChanges.map((change) => change.text ?? ''),
    ].map((text) => text.toLowerCase());
    for (const identifier of hostedStainlessIdentifiers) {
      expect(writtenTexts.filter((text) => text.includes(identifier))).toEqual([]);
    }
  });

  it('applies with git mv, so the renames are staged and nothing Stainless is left', async () => {
    const root = repository([
      ['stainless.yml', config],
      ['.stainless/workspace.json', '{\n  "stainless_config": "../stainless.yml"\n}\n'],
    ]);

    await applyStainlessImport(root);

    expect(readFileSync(join(root, 'stainlex.yml'), 'utf8')).toBe(importedConfig);
    expect(existsSync(join(root, '.stainless', 'workspace.json'))).toBe(false);
    expect(git(root, 'status', '--porcelain', '--untracked-files=all').split('\n')).toEqual([
      'RM .stainless/workspace.json -> .stainlex/workspace.json',
      'RM stainless.yml -> stainlex.yml',
      '?? .stainlex/.gitignore',
    ]);
    expect(stainlessImporter.detect({ startDirectory: root })).toBeNull();
  });

  it('plans the same bytes from the same files', async () => {
    const root = repository([['stainless.yml', everyKeyText]]);
    mkdirSync(join(root, 'docs'));
    writeFiles(root, [['docs/setup.md', 'Edit stainless.yml\n']]);

    const first = await planStainlessImport(root);
    const second = await planStainlessImport(root);

    expect(second.plan).toEqual(first.plan);
  });
});
