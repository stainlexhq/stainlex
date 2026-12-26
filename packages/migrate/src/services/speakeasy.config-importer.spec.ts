import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { afterEach, describe, expect, it } from 'vitest';

import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import {
  createCollector,
  createSpeakeasyImporter,
  listConfigProblems,
  noChoices,
  readMistralPin,
  removeProject,
  writeProject,
} from './speakeasy-importer.spec-support.js';

const fixture = (name: string): string =>
  readFileSync(
    fileURLToPath(new URL(`../../../../test/fixtures/import/speakeasy/${name}`, import.meta.url)),
    'utf8',
  );

/** The three registry locations of the pinned workflow, and the local files an exported copy uses. */
const exportedLocations: ReadonlyMap<string, string> = new Map([
  [
    'registry.speakeasyapi.dev/mistral-dev/mistral-dev/mistral-openapi:v2',
    './openapi/mistral.yaml',
  ],
  [
    'registry.speakeasyapi.dev/mistral-dev/mistral-dev/mistral-openapi-azure:v2',
    './openapi/azure.yaml',
  ],
  [
    'registry.speakeasyapi.dev/mistral-dev/mistral-dev/mistral-openapi-google-cloud:v2',
    './openapi/gcp.yaml',
  ],
]);

/** The pinned workflow with its registry sources replaced by exported specs. */
function exportedWorkflow(): string {
  let text = readMistralPin('workflow.yaml');
  for (const [registry, local] of exportedLocations) {
    text = text.replace(`${registry}\n`, `${local}\n`);
  }
  return text;
}

/** The pinned `.speakeasy/` files, with the three exported specs, as an SDK repository holds them. */
function mistralExported(
  extra: ReadonlyMap<string, string> = new Map(),
): ReadonlyMap<string, string> {
  const spec = fixture('mistral-exported-openapi.yaml');
  return new Map([
    ['.speakeasy/workflow.yaml', exportedWorkflow()],
    ['.speakeasy/gen.yaml', readMistralPin('gen.yaml')],
    ['.speakeasy/gen.lock', readMistralPin('gen.lock')],
    ['.speakeasy/python-overlay.yaml', readMistralPin('python-overlay.yaml')],
    ['openapi/mistral.yaml', spec],
    ['openapi/azure.yaml', spec],
    ['openapi/gcp.yaml', spec],
    ...extra,
  ]);
}

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    removeProject(root);
  }
});

/** Makes a project, remembering it for cleanup. */
function projectOf(files: ReadonlyMap<string, string>): string {
  const root = writeProject(files);
  roots.push(root);
  return root;
}

/** Plans an import of the project with the choices, returning the plan and every finding. */
async function planFor(
  root: string,
  choices: Partial<IImportContext> = {},
  trackedFiles: readonly string[] = [],
): Promise<{ plan: IImportPlan; findings: readonly IDiagnostic[] }> {
  const importer = createSpeakeasyImporter(trackedFiles);
  const match = importer.detect({ startDirectory: root });
  if (match === null) {
    throw new Error('the project was not detected');
  }
  const collector = createCollector();
  const plan = await importer.plan(match, { ...noChoices(root), ...choices }, collector);
  return { plan, findings: collector.list() };
}

/** The findings of one code. */
const withCode = (findings: readonly IDiagnostic[], code: string): readonly IDiagnostic[] =>
  findings.filter((finding) => finding.code === code);

describe('SpeakeasyConfigImporter', () => {
  it('detects a project by its workflow and its gen.yaml, and lists the targets as APIs', () => {
    const root = projectOf(mistralExported());
    const importer = createSpeakeasyImporter();
    const match = importer.detect({ startDirectory: root });

    expect(match?.apiNames).toEqual(['mistralai-azure-sdk', 'mistralai-gcp-sdk', 'mistralai-sdk']);
    expect(match?.markerPaths).toHaveLength(2);
    expect(match?.specPaths.map((path) => path.split('/').at(-1))).toEqual([
      'azure.yaml',
      'gcp.yaml',
      'mistral.yaml',
    ]);
    expect(importer.detect({ startDirectory: join(root, 'openapi') })).toBeNull();
  });

  it('the pinned mistral project: three Import/SpecNotLocal, one Import/MultipleApis, nothing planned', async () => {
    const root = projectOf(
      new Map([
        ['.speakeasy/workflow.yaml', readMistralPin('workflow.yaml')],
        ['.speakeasy/gen.yaml', readMistralPin('gen.yaml')],
        ['.speakeasy/gen.lock', readMistralPin('gen.lock')],
        ['.speakeasy/workflow.lock', readMistralPin('workflow.lock')],
        ['.speakeasy/python-overlay.yaml', readMistralPin('python-overlay.yaml')],
      ]),
    );
    const { plan, findings } = await planFor(root);

    const notLocal = withCode(findings, 'Import/SpecNotLocal');
    expect(notLocal).toHaveLength(3);
    expect(notLocal.map(({ severity }) => severity)).toEqual([
      DiagnosticSeverity.error,
      DiagnosticSeverity.error,
      DiagnosticSeverity.error,
    ]);
    expect(notLocal[0]?.message).toContain('mistral-azure-source');
    expect(notLocal[0]?.fix).toContain('--spec');
    expect(notLocal[0]?.location.config?.line).toBe(6);
    expect(withCode(findings, 'Import/MultipleApis')).toHaveLength(1);
    expect(plan.configText).toBeNull();
    expect(plan.fileChanges).toEqual([]);
  });

  it('one pinned target alone is one Import/SpecNotLocal', async () => {
    const root = projectOf(
      new Map([
        ['.speakeasy/workflow.yaml', readMistralPin('workflow.yaml')],
        ['.speakeasy/gen.yaml', readMistralPin('gen.yaml')],
      ]),
    );
    const { plan, findings } = await planFor(root, { apiName: 'mistralai-sdk' });

    expect(withCode(findings, 'Import/SpecNotLocal')).toHaveLength(1);
    expect(withCode(findings, 'Import/MultipleApis')).toEqual([]);
    expect(plan.configText).toBeNull();
  });

  it('imports an exported mistral target with --api: mapped keys, a loadable config, a seeded manifest', async () => {
    const root = projectOf(mistralExported());
    const { plan, findings } = await planFor(root, { apiName: 'mistralai-sdk' });
    const text = plan.configText ?? '';

    expect(listConfigProblems(plan)).toEqual([]);
    expect(text).toContain('default_client_name: Mistral');
    expect(text).toContain('default_env_prefix: MISTRAL');
    expect(text).toContain('package_name: mistralai');
    expect(text).toContain('production_repo: mistralai/client-python');
    expect(text).toContain('pypi: true');
    expect(text).not.toContain('asyncMode');
    expect(text).not.toContain('fixes');
    expect(withCode(findings, 'Import/SpecNotLocal')).toEqual([]);
    expect(plan.workspaceFile).toContain('"output_path": "../sdks/python"');
    expect(plan.fileChanges).toEqual([
      {
        kind: ImportFileChangeKind.write,
        path: join(root, '.release-please-manifest.json'),
        destination: null,
        text: '{\n  ".": "3.14.0"\n}\n',
      },
    ]);
    expect(plan.checklist.map(({ location }) => location)).toContain(
      'repository settings: secrets',
    );
  });

  it('reports every style key, fix flag and build hook once, with its reason, and carries none', async () => {
    const root = projectOf(mistralExported());
    const { findings } = await planFor(root, { apiName: 'mistralai-sdk' });
    const noEquivalent = withCode(findings, 'Import/NoEquivalent').map(({ message }) => message);

    expect(noEquivalent).toContainEqual(
      expect.stringContaining('`generation.fixes.nameResolutionDec2023`'),
    );
    expect(noEquivalent).toContainEqual(expect.stringContaining('`python.asyncMode`'));
    expect(noEquivalent).toContainEqual(
      expect.stringContaining('`python.compileCommands`: a build hook'),
    );
    expect(noEquivalent).toContainEqual(
      expect.stringContaining('`python.fixFlags.responseRequiredSep2024`'),
    );
    expect(noEquivalent).toContainEqual(
      expect.stringContaining('`python.enableCustomCodeRegions`'),
    );
    expect(new Set(noEquivalent).size).toBe(noEquivalent.length);
    expect(withCode(findings, 'Import/NotImported').map(({ message }) => message)).toContainEqual(
      expect.stringContaining('`generation.persistentEdits.enabled`'),
    );
    expect(withCode(findings, 'Import/NotImported').map(({ message }) => message)).toContainEqual(
      expect.stringContaining('speakeasyVersion'),
    );
  });

  it('translates the listed-nowhere python-overlay.yaml into one transform, with a warning', async () => {
    const root = projectOf(mistralExported());
    const { plan, findings } = await planFor(root, { apiName: 'mistralai-sdk' });

    expect(plan.configText).toContain('command: remove');
    expect(plan.configText).toContain('reason: .speakeasy/python-overlay.yaml action 0');
    const [partial] = withCode(findings, 'Import/PartialMapping');
    expect(partial?.message).toContain('python-overlay.yaml is not listed in workflow.yaml');
  });

  it('a target with its own output directory keeps that path in the workspace file and the manifest', async () => {
    const root = projectOf(mistralExported());
    const { plan } = await planFor(root, { apiName: 'mistralai-azure-sdk' });

    expect(plan.workspaceFile).toContain('"output_path": "../packages/azure"');
    expect(plan.fileChanges[0]?.text).toBe('{\n  "packages/azure": "3.14.0"\n}\n');
  });

  it('seeds the manifest only when the repository has none', async () => {
    const root = projectOf(
      mistralExported(new Map([['.release-please-manifest.json', '{ ".": "1.0.0" }\n']])),
    );
    const { plan } = await planFor(root, { apiName: 'mistralai-sdk' });

    expect(plan.fileChanges).toEqual([]);
  });

  it('asks for --spec when only gen.yaml is there, and imports with it', async () => {
    const files = new Map([
      ['.speakeasy/gen.yaml', readMistralPin('gen.yaml')],
      ['openapi.yaml', fixture('mistral-exported-openapi.yaml')],
    ]);
    const root = projectOf(files);
    const alone = await planFor(root);
    const [missing] = withCode(alone.findings, 'Import/MissingValue');

    expect(alone.plan.configText).toBeNull();
    expect(missing?.severity).toBe(DiagnosticSeverity.error);
    expect(missing?.fix).toContain('--spec');

    const named = await planFor(root, { specOverrides: [join(root, 'openapi.yaml')] });

    expect(listConfigProblems(named.plan)).toEqual([]);
    expect(named.plan.configText).toContain('package_name: mistralai');
  });

  it('maps a gen.yaml cli block row by row', async () => {
    const root = projectOf(
      new Map([
        ['.speakeasy/gen.yaml', fixture('cli-gen.yaml')],
        ['petstore.yaml', fixture('petstore.yaml')],
      ]),
    );
    const { plan, findings } = await planFor(root, {
      specOverrides: [join(root, 'petstore.yaml')],
    });
    const text = plan.configText ?? '';

    expect(text).toContain('binary_name: acme');
    expect(text).toContain('go_module_path_override: github.com/acme/acme-cli');
    expect(text).toContain('default_env_prefix: ACME');
    expect(text).toContain('default_client_name: Acme');
    expect(withCode(findings, 'Import/NotImported').map(({ message }) => message)).toContainEqual(
      expect.stringContaining('`cli.generateRelease`'),
    );
    const noEquivalent = withCode(findings, 'Import/NoEquivalent').map(({ message }) => message);
    expect(noEquivalent).toContainEqual(expect.stringContaining('`cli.removeStutter`'));
    expect(noEquivalent).toContainEqual(expect.stringContaining('`cli.interactiveTheme.accent`'));
    expect(noEquivalent).toContainEqual(expect.stringContaining('`cli.enableCustomCodeRegions`'));
    expect(noEquivalent).toContainEqual(expect.stringContaining('`--transform`'));
    expect(plan.fileChanges[0]?.text).toBe('{\n  ".": "0.2.0"\n}\n');
  });

  it('maps a switched-on Homebrew tap, and names every other CLI release channel', async () => {
    const root = projectOf(
      new Map([
        ['.speakeasy/gen.yaml', fixture('cli-distribution-gen.yaml')],
        ['petstore.yaml', fixture('petstore.yaml')],
      ]),
    );
    const { plan, findings } = await planFor(root, {
      specOverrides: [join(root, 'petstore.yaml')],
    });
    const messagesOf = (code: string): readonly string[] =>
      withCode(findings, code).map(({ message }) => message);

    expect(plan.configText).toContain('tap_repo: acme/homebrew-tap');
    expect(plan.configText).not.toContain('winget');
    expect(messagesOf('Import/NoEquivalent')).toEqual(
      expect.arrayContaining([
        expect.stringContaining('`cli.distribution.nfpm`: stainlex always builds'),
        expect.stringContaining('`cli.interactiveMode`: the stainlex CLI never asks'),
        expect.stringContaining('`cli.interactiveAuth`: the stainlex CLI has no login command'),
        expect.stringContaining('`cli.baseErrorName`'),
      ]),
    );
    expect(messagesOf('Import/NotImported')).toContainEqual(
      expect.stringContaining('`cli.distribution.winget`: this release channel is switched off'),
    );
    expect(messagesOf('Import/NoEquivalent').join(' ')).not.toContain('homebrew');
  });

  it('does not set a Homebrew tap that is switched off', async () => {
    const root = projectOf(
      new Map([
        [
          '.speakeasy/gen.yaml',
          fixture('cli-distribution-gen.yaml').replace('enabled: true # tap', 'enabled: false'),
        ],
        ['petstore.yaml', fixture('petstore.yaml')],
      ]),
    );
    const { plan, findings } = await planFor(root, {
      specOverrides: [join(root, 'petstore.yaml')],
    });

    expect(plan.configText).not.toContain('tap_repo');
    expect(withCode(findings, 'Import/NotImported').map(({ message }) => message)).toContainEqual(
      expect.stringContaining('`cli.distribution.homebrew`'),
    );
  });

  it('maps a Go packageName to the documented module path override', async () => {
    const root = projectOf(
      new Map([
        ['.speakeasy/gen.yaml', fixture('go-gen.yaml')],
        ['petstore.yaml', fixture('petstore.yaml')],
      ]),
    );
    const { plan } = await planFor(root, { specOverrides: [join(root, 'petstore.yaml')] });
    const text = plan.configText ?? '';

    expect(text).toContain('go_module_path_override: github.com/acme/acme-go');
    expect(text).not.toContain('module_path: github.com');
    expect(text).not.toMatch(/^ {4}package_name: github/m);
    expect(text).toContain('production_repo: acme/acme-go');
  });

  it('both test switches write settings.disable_mock_tests, and neither default writes it', async () => {
    const off = projectOf(
      new Map([
        ['.speakeasy/gen.yaml', fixture('go-gen.yaml')],
        ['petstore.yaml', fixture('petstore.yaml')],
      ]),
    );
    const on = projectOf(
      new Map([
        ['.speakeasy/gen.yaml', fixture('switches-on-gen.yaml')],
        ['petstore.yaml', fixture('petstore.yaml')],
      ]),
    );
    const disabled = await planFor(off, { specOverrides: [join(off, 'petstore.yaml')] });
    const enabled = await planFor(on, { specOverrides: [join(on, 'petstore.yaml')] });

    expect(disabled.plan.configText).toContain('disable_mock_tests: true');
    expect(disabled.plan.configText).not.toContain('disable_tests');
    expect(enabled.plan.configText).not.toContain('disable_mock_tests');
    expect(enabled.plan.configText).not.toContain('disable_tests');
  });

  it('carries .genignore into keep_files, rebased to the target directory', async () => {
    const root = projectOf(
      mistralExported(new Map([['packages/azure/.genignore', 'src/custom.py\n']])),
    );
    const { plan } = await planFor(root, { apiName: 'mistralai-azure-sdk' });

    expect(plan.configText).toContain('keep_files:\n      - packages/azure/src/custom.py');
  });

  it('refuses merged inputs and an unknown --api, and has no stainlex target for java', async () => {
    const merged = projectOf(
      new Map([
        [
          '.speakeasy/workflow.yaml',
          'workflowVersion: 1.0.0\nsources:\n  s:\n    inputs:\n      - location: ./a.yaml\n      - location: ./b.yaml\ntargets:\n  t:\n    target: python\n    source: s\n',
        ],
      ]),
    );
    const mergedRun = await planFor(merged);
    const unknown = await planFor(projectOf(mistralExported()), { apiName: 'nope' });
    const java = await planFor(
      projectOf(
        new Map([
          [
            '.speakeasy/workflow.yaml',
            'workflowVersion: 1.0.0\nsources:\n  s:\n    inputs:\n      - location: ./a.yaml\ntargets:\n  j:\n    target: java\n    source: s\n',
          ],
        ]),
      ),
    );

    expect(withCode(mergedRun.findings, 'Import/MultipleApis')[0]?.message).toContain(
      'merges 2 inputs',
    );
    expect(withCode(unknown.findings, 'Import/MissingValue')[0]?.message).toContain('--api nope');
    expect(withCode(java.findings, 'Import/NoEquivalent')[0]?.message).toContain('no java target');
    expect([mergedRun, unknown, java].map(({ plan }) => plan.configText)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it('plans the same bytes on every run', async () => {
    const root = projectOf(mistralExported());
    const first = await planFor(root, { apiName: 'mistralai-sdk' });
    const second = await planFor(root, { apiName: 'mistralai-sdk' });

    expect(second.plan).toEqual(first.plan);
    expect(second.findings).toEqual(first.findings);
  });
});
