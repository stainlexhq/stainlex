import { fileURLToPath } from 'node:url';

import { createConfigModule, type IConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { MigrationKeyStatus } from '../enums/migration-key-status.enum.js';
import type { IMigrationClassification } from '../interfaces/i-migration-classification.js';
import { createMigrateModule } from '../migrate.module.js';
import { exportCheckParts } from './export-check-parts.spec-support.js';
import { createParityModuleParts } from './parity-runner.spec-support.js';

const petStoreConfig = fileURLToPath(
  new URL(
    '../../../../test/fixtures/config/real/stainless-docs-platform-pet-store/stainless.yml',
    import.meta.url,
  ),
);
const configModule: IConfigModule = createConfigModule(
  createSourcePositionsModule().yamlSourceService,
);
const { migrationClassificationService } = createMigrateModule(
  configModule,
  exportCheckParts,
  { now: (): Date => new Date(0) },
  createParityModuleParts(),
);

/** Classifies a config file's keys and the given extensions, through the real config pipeline. */
function classifyFile(path: string, extensionNames: readonly string[]): IMigrationClassification {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(path, collector);
  const config = configModule.configValidationService.validate(document, collector);
  if (config === null) {
    throw new Error(`${path} did not validate`);
  }
  return migrationClassificationService.classify({ document, config, extensionNames, collector });
}

describe('MigrationClassificationService', () => {
  it('classifies targets.node as renamed to targets.typescript', () => {
    expect(migrationClassificationService.classifyKey('targets.node')).toEqual({
      key: 'targets.node',
      status: MigrationKeyStatus.renamed,
      owner: 'F21',
      diagnosticCode: 'Migration/DeprecatedTarget',
      replacement: 'targets.typescript',
    });
    expect(migrationClassificationService.classifyKey('targets.node.package_name')).toMatchObject({
      status: MigrationKeyStatus.renamed,
      replacement: 'targets.typescript.package_name',
    });
  });

  it('classifies a schema-flagged rename and the keys beneath it as renamed', () => {
    expect(
      migrationClassificationService.classifyKey('openapi.transformations[0].command'),
    ).toMatchObject({
      status: MigrationKeyStatus.renamed,
      owner: 'F5',
      diagnosticCode: 'Config/Deprecated',
      replacement: 'openapi.transforms[0].command',
    });
  });

  it('classifies an unknown key as undocumented with Config/UndocumentedKey', () => {
    expect(migrationClassificationService.classifyKey('organisation')).toEqual({
      key: 'organisation',
      status: MigrationKeyStatus.undocumented,
      owner: null,
      diagnosticCode: 'Config/UndocumentedKey',
      replacement: null,
    });
    expect(migrationClassificationService.classifyExtensions(['x-stainless-nope'])).toEqual([
      expect.objectContaining({
        status: MigrationKeyStatus.undocumented,
        diagnosticCode: 'Config/UndocumentedKey',
      }),
    ]);
  });

  it('classifies a known unbuilt key as notYetHonoured with Config/NotYetHonoured', () => {
    expect(
      migrationClassificationService.classifyKey('targets.go.options.code_style'),
    ).toMatchObject({
      status: MigrationKeyStatus.notYetHonoured,
      owner: 'F23',
      diagnosticCode: 'Config/NotYetHonoured',
    });
  });

  it('classifies codeflow.reviewers, read by the release mode, as honouredLocal with Migration/HostedServiceKey (M6-H)', () => {
    expect(migrationClassificationService.classifyKey('codeflow.reviewers')).toMatchObject({
      status: MigrationKeyStatus.honouredLocal,
      owner: 'F38',
      diagnosticCode: 'Migration/HostedServiceKey',
    });
  });

  it('classifies organization.github_org as honoured (task 1374, F37)', () => {
    expect(migrationClassificationService.classifyKey('organization.github_org')).toMatchObject({
      status: MigrationKeyStatus.honoured,
      owner: 'F37',
      diagnosticCode: null,
    });
  });

  it('classifies a built key as honoured and a built hosted-service key as honouredLocal', () => {
    expect(migrationClassificationService.classifyKey('organization.name')).toMatchObject({
      status: MigrationKeyStatus.honoured,
      diagnosticCode: null,
    });
    expect(migrationClassificationService.classifyKey('settings.mock_server')).toMatchObject({
      status: MigrationKeyStatus.honouredLocal,
      diagnosticCode: 'Config/MockServerSubstituted',
    });
  });

  it('classifies every key of the pet-store config once', () => {
    const classification = classifyFile(petStoreConfig, []);
    const keyPaths = classification.keys.map(({ key }) => key);
    const document = configModule.configLoaderService.load(
      petStoreConfig,
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(keyPaths).toEqual(document.positions.keyPaths());
    expect(new Set(keyPaths).size).toBe(keyPaths.length);
    expect(keyPaths.length).toBeGreaterThan(0);
    const statusOf = (keyPath: string): MigrationKeyStatus | undefined =>
      classification.keys.find(({ key }) => key === keyPath)?.status;
    expect(statusOf('organization.name')).toBe(MigrationKeyStatus.honoured);
    expect(statusOf('targets.typescript.package_name')).toBe(MigrationKeyStatus.honoured);
    expect(statusOf('targets.typescript.publish.npm')).toBe(MigrationKeyStatus.honoured);
    expect(classification.editions.topLevel).toBe('2026-01-30');
  });

  it('classifies a catalogued honoured extension with its catalogue owner', () => {
    expect(
      migrationClassificationService.classifyExtensions(['x-stainless-terraform-configurability']),
    ).toEqual([expect.objectContaining({ status: MigrationKeyStatus.honoured, owner: 'F29' })]);
  });

  it('lists each extension once, sorted by name', () => {
    const names = ['x-stainless-skip', 'x-stainless-method', 'x-stainless-skip'];

    expect(migrationClassificationService.classifyExtensions(names).map(({ key }) => key)).toEqual([
      'x-stainless-method',
      'x-stainless-skip',
    ]);
  });
});
