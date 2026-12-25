import { fileURLToPath } from 'node:url';

import { createConfigModule, type IConfigModule } from '@stainlex/config';
import {
  createDiagnosticsModule,
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
  SuppressionKind,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import type { IMigrationInputs } from '../interfaces/i-migration-inputs.js';
import type { IMigrationReport } from '../interfaces/i-migration-report.js';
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
const { migrationClassificationService, migrationReportService } = createMigrateModule(
  configModule,
  exportCheckParts,
  { now: (): Date => new Date(0) },
  createParityModuleParts(),
);
const { diagnosticSuppressionService } = createDiagnosticsModule();

const inputs: IMigrationInputs = {
  configPath: 'stainless.yml',
  specPaths: ['openapi.yml'],
  workspaceFilePath: null,
  projectName: 'acme',
  transformCount: 2,
  discoveryRule: 'the current-directory stainless.yml',
  configHash: '0'.repeat(32),
  specHash: '1'.repeat(32),
};

/** A finding on a config key of the pet-store config, at the given severity. */
function findingAt(severity: DiagnosticSeverity): IDiagnostic {
  return {
    code: 'Config/NotYetHonoured',
    severity,
    message: 'The key is documented but not built yet | it is ignored.',
    location: {
      spec: null,
      config: { file: 'stainless.yml', line: 3, column: 1, keyPath: 'targets.go' },
      surface: null,
    },
    target: null,
    fix: null,
  };
}

/** Classifies the pet-store config through the real config pipeline and writes its report. */
function reportOver(diagnostics: readonly IDiagnostic[]): IMigrationReport {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(petStoreConfig, collector);
  const config = configModule.configValidationService.validate(document, collector);
  if (config === null) {
    throw new Error('the pet-store config did not validate');
  }
  const classification = migrationClassificationService.classify({
    document,
    config,
    extensionNames: ['x-stainless-naming', 'x-stainless-made-up'],
    collector,
  });
  return migrationReportService.build({
    inputs,
    classification,
    diagnostics,
    isPreviewWithoutConfig: false,
    importSummary: null,
  });
}

describe('MigrationReportService', () => {
  it('writes byte-identical reports on two runs', () => {
    const diagnostics = [findingAt(DiagnosticSeverity.warning)];
    const first = reportOver(diagnostics);
    const second = reportOver(diagnostics);

    const markdown = migrationReportService.renderMarkdown(first);

    expect(markdown).toBe(migrationReportService.renderMarkdown(second));
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(markdown).not.toContain('\r');
    expect(markdown.endsWith('\n')).toBe(true);
    expect(markdown.match(/^## /gmu)).toHaveLength(6);
  });

  it('lists every key once, with its owner, and the findings with the key owner', () => {
    const report = reportOver([findingAt(DiagnosticSeverity.warning)]);

    expect(report.summary.keyCount).toBe(report.keys.length);
    expect(report.summary.keyStatuses.reduce((total, { count }) => total + count, 0)).toBe(
      report.keys.length,
    );
    expect(report.findings).toEqual([
      expect.objectContaining({
        code: 'Config/NotYetHonoured',
        file: 'stainless.yml',
        line: 3,
        key: 'targets.go',
      }),
    ]);
    expect(report.extensions.map(({ key }) => key)).toEqual([
      'x-stainless-made-up',
      'x-stainless-naming',
    ]);
    expect(migrationReportService.renderMarkdown(report)).toContain('- Hosted project: `acme`');
    expect(migrationReportService.renderMarkdown(report)).toContain('- Transforms: 2 configured');
    expect(migrationReportService.renderMarkdown(report)).toContain(
      String.raw`not built yet \| it is ignored`,
    );
  });

  it('exits 1 on an unsuppressed error and 0 once it is ignored', () => {
    const error = findingAt(DiagnosticSeverity.error);
    const { diagnostics: kept } = diagnosticSuppressionService.apply([error], [], {
      reportsUnused: false,
      unreachedCodes: [],
    });
    const { diagnostics: afterIgnore } = diagnosticSuppressionService.apply(
      [error],
      [
        {
          code: 'Config/NotYetHonoured',
          kind: SuppressionKind.everywhere,
          value: null,
          target: null,
          reason: 'accepted for now',
          ruleLocation: null,
        },
      ],
      { reportsUnused: false, unreachedCodes: [] },
    );

    const failing = reportOver(kept);
    const ignored = reportOver(afterIgnore);

    expect(failing.result).toEqual({ errorCount: 1, warningCount: 0, isFailing: true });
    expect(migrationReportService.renderMarkdown(failing)).toContain(
      'Result: FAILED (1 error, 0 warnings)',
    );
    expect(ignored.result).toEqual({ errorCount: 0, warningCount: 0, isFailing: false });
    expect(migrationReportService.renderMarkdown(ignored)).toContain(
      'Result: PASSED (0 errors, 0 warnings)',
    );
  });

  it('passes with warnings, and fails when no report could be built', () => {
    const warned = reportOver([findingAt(DiagnosticSeverity.warning)]);
    const unread = migrationReportService.build({
      isPreviewWithoutConfig: false,
      importSummary: null,
      inputs: null,
      classification: null,
      diagnostics: [],
    });

    expect(warned.result.isFailing).toBe(false);
    expect(migrationReportService.renderMarkdown(warned)).toContain(
      'Result: PASSED with warnings (0 errors, 1 warning)',
    );
    expect(unread.result.isFailing).toBe(true);
    expect(unread.inputs).toBeNull();
    expect(migrationReportService.renderMarkdown(unread)).toContain('Not available');
  });

  it('points a passing report at stainlex adopt, which exists, as its last next step', () => {
    const passing = reportOver([]);

    expect(passing.result.isFailing).toBe(false);
    expect(passing.nextSteps.at(-1)).toBe(
      'Then run `stainlex adopt <repo> --frozen-at <time>` for each SDK repository; `stainlex adopt --help` lists its steps and flags.',
    );
  });

  it('lists the export items no file can show as manual next steps, and none without them', () => {
    const base = {
      inputs: null,
      classification: null,
      diagnostics: [],
      isPreviewWithoutConfig: false,
      importSummary: null,
    };
    const withManual = migrationReportService.build({
      ...base,
      manualExportItems: [{ id: 'X4', description: 'Export each branch.' }],
    });

    expect(withManual.nextSteps).toContain('Manual, not verified: X4. Export each branch.');
    expect(migrationReportService.build(base).nextSteps).not.toContainEqual(
      expect.stringContaining('Manual'),
    );
  });
});
