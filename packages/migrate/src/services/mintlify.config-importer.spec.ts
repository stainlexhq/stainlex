import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { SpecPointerService, TransformTargetService } from '@stainlex/openapi';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import { MintlifyConfigImporter } from './mintlify.config-importer.js';
import { MintlifyConfigReaderService } from './mintlify-config-reader.service.js';
import { MintlifyOpenapiSectionService } from './mintlify-openapi-section.service.js';
import { OverlayTransformService } from './overlay-transform.service.js';
import { RootMergeTransformService } from './root-merge-transform.service.js';

const { yamlSourceService } = createSourcePositionsModule();
const specPointerService = new SpecPointerService();
const { configLoaderService, configValidationService } = createConfigModule(yamlSourceService);
const importer = new MintlifyConfigImporter({
  mintlifyConfigReaderService: new MintlifyConfigReaderService(yamlSourceService),
  mintlifyOpenapiSectionService: new MintlifyOpenapiSectionService(
    yamlSourceService,
    new OverlayTransformService(
      new TransformTargetService(specPointerService),
      specPointerService,
      new RootMergeTransformService(),
    ),
  ),
  yamlEditService: new YamlEditService(),
});
const apiBlockDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/import/mintlify/api-block', import.meta.url),
);
const pinDirectory = fileURLToPath(
  new URL('../../../../test/reference/.cache/mintlify-guides-b7251429-source', import.meta.url),
);
const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-mintlify-'));

afterAll(() => {
  rmSync(temporaryRoot, { recursive: true, force: true });
});

const context: IImportContext = {
  startDirectory: '',
  apiName: null,
  targets: [],
  org: null,
  specOverrides: [],
  isDirtyAllowed: false,
};

/** Detects and plans one directory. */
async function importFrom(
  directory: string,
  choices: Partial<IImportContext> = {},
): Promise<{
  match: IImportSourceMatch;
  configText: string | null;
  findings: readonly IDiagnostic[];
}> {
  const match = importer.detect({ startDirectory: directory });
  if (match === null) {
    throw new Error(`no Mintlify project in ${directory}`);
  }
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const plan = await importer.plan(
    match,
    { ...context, startDirectory: directory, ...choices },
    collector,
  );
  return { match, configText: plan.configText, findings: collector.list() };
}

/** The codes of the findings, in order. */
function codesOf(findings: readonly IDiagnostic[]): string[] {
  return findings.map(({ code }) => code);
}

describe('MintlifyConfigImporter', () => {
  it.skipIf(!existsSync(pinDirectory))(
    'imports the mintlify-guides pin as a name and a needs-a-spec finding',
    async () => {
      const { configText, findings } = await importFrom(pinDirectory);

      expect(configText).toBe(
        'organization:\n  name: Mintlify Guides\ntargets:\n  typescript:\n    package_name: mintlify-guides\n',
      );
      expect(codesOf(findings)).toEqual([
        'Import/MissingValue',
        'Import/Guessed',
        'Import/NotImported',
      ]);
      expect(findings[0]?.message).toContain('names no OpenAPI spec');
    },
  );

  it('imports a docs.json with no api block as a name and a needs-a-spec finding', async () => {
    const directory = join(temporaryRoot, 'name-only');
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, 'docs.json'),
      JSON.stringify({
        $schema: 'https://mintlify.com/docs.json',
        name: 'Name Only',
        theme: 'mint',
      }),
    );

    const { configText, findings } = await importFrom(directory);

    expect(configText).toBe(
      [
        'organization:',
        '  name: Name Only',
        'targets:',
        '  typescript:',
        '    package_name: name-only',
        '',
      ].join('\n'),
    );
    expect(codesOf(findings)).toEqual([
      'Import/MissingValue',
      'Import/Guessed',
      'Import/NotImported',
    ]);
  });

  it('imports an api block: spec, overlay, example languages and a TypeScript default', async () => {
    const { match, configText, findings } = await importFrom(apiBlockDirectory);

    expect(match.specPaths).toEqual([
      `${apiBlockDirectory.replaceAll('\\', '/')}/api-reference/openapi.yaml`,
    ]);
    expect(configText).toBe(
      [
        'organization:',
        '  name: Acme Docs',
        'targets:',
        '  typescript:',
        '    package_name: acme-docs',
        'openapi:',
        '  transforms:',
        '    - command: merge',
        '      reason: overlay.yaml action 0',
        '      args:',
        '        target: $.info',
        '        value:',
        '          description: Acme public API',
        '  code_samples:',
        '    mintlify: true',
        '  code_sample_languages:',
        '    curl: true',
        '    python: true',
        '    typescript: true',
        '',
      ].join('\n'),
    );
    expect(codesOf(findings)).toEqual([
      'Import/PartialMapping',
      'Import/Guessed',
      'Import/NotImported',
      'Import/NotImported',
      'Import/NotImported',
    ]);
    expect(findings[1]?.message).toContain('`--target <name>`');
  });

  it('writes a config that loads and validates', async () => {
    const { configText } = await importFrom(apiBlockDirectory, { targets: ['python'] });
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const document = configLoaderService.loadBytes(
      '/repo/stainlex.yml',
      new TextEncoder().encode(configText ?? ''),
      collector,
    );

    expect(configValidationService.validate(document, collector)).not.toBeNull();
    expect(
      collector.list().filter(({ severity }) => severity === DiagnosticSeverity.error),
    ).toEqual([]);
  });

  it('reports a hosted spec and several specs, and picks one with --api', async () => {
    const directory = join(temporaryRoot, 'several');
    const write = (name: string, text: string): void => writeFileSync(join(directory, name), text);
    mkdirSync(directory, { recursive: true });
    write(
      'docs.json',
      JSON.stringify({
        name: 'Two',
        api: { openapi: ['a.yaml', 'b.yaml', 'https://x.test/c.json'] },
      }),
    );
    write('a.yaml', 'openapi: 3.0.3\ninfo: { title: A, version: 1 }\npaths: {}\n');
    write('b.yaml', 'openapi: 3.0.3\ninfo: { title: B, version: 1 }\npaths: {}\n');

    const unpicked = await importFrom(directory);
    const picked = await importFrom(directory, { apiName: 'b' });

    expect(unpicked.match.apiNames).toEqual(['a', 'b']);
    expect(codesOf(unpicked.findings)).toContain('Import/MultipleApis');
    expect(codesOf(unpicked.findings)).toContain('Import/SpecNotLocal');
    expect(codesOf(picked.findings)).not.toContain('Import/MultipleApis');
  });

  it('detects nothing without a Mintlify $schema or an api block', () => {
    const directory = join(temporaryRoot, 'plain');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'docs.json'), '{ "name": "Plain" }');

    expect(importer.detect({ startDirectory: directory })).toBeNull();
  });
});
